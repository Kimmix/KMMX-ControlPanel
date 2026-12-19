import { EFFECTS, RESPONSES, SETTINGS_DEFAULTS, VISEMES, type FlatSettings } from '../state/defaults';
import {
  bool, decodeDisplayEffect, decodeFaceSizes, decodeFaceState, decodeLighting, decodeMotionFlags, decodeVisemeScales, decodeVisemeSettings,
  encodeDisplayEffect, encodeFaceSizes, encodeFaceState, encodeLighting, encodeMotionFlags, encodeVisemeScales, encodeVisemeSettings,
  fromFirmware255, hexFromRgb, MOTION_BITS, readU8, rgbFromHex, scaleFromWire, scaleToWire, toFirmware255, u8, type CharacteristicName,
} from './protocol';
import type { DeviceWrite } from './types';

// The app's settings ↔ KMMX characteristics. The panel's controls are the mockup's (state/defaults.ts);
// this maps each one to the bytes the root controller writes (src/core/control.js, src/core/viseme.js).

/**
 * One GATT write. `verify` reads the value back: lip-sync tuning as the root controller does, and grouped
 * records, which the firmware rejects whole when any field is out of range ('record': the same bytes).
 */
export interface WriteOp {
  name: CharacteristicName;
  bytes: Uint8Array<ArrayBuffer>;
  verify?: 'visemeSettings' | 'visemeScales' | 'record';
}

const percent = (value: number) => Math.round(Math.max(0, Math.min(100, value)));

const DEFAULTS: FlatSettings = { ...SETTINGS_DEFAULTS.display, ...SETTINGS_DEFAULTS.lip, ...SETTINGS_DEFAULTS.motion, ...SETTINGS_DEFAULTS.cooling };

/** Settings that are written as one record: a change to any key writes the whole group. */
const GROUPS = {
  displayEffect: ['effect', 'led', 'led2', 'thickness', 'speed', 'direction'],
  lighting: ['displayBrightness', 'horn', 'cheek', 'cheekColor', 'sparkle'],
  faceSizes: ['faceEye', 'faceMouth', 'faceNose'],
  motionEnableFlags: MOTION_BITS,
  visemeSettings: ['gate', 'size', 'response'],
  visemeScales: VISEMES,
} as const satisfies Partial<Record<CharacteristicName, readonly (keyof FlatSettings)[]>>;

/** What the panel knows of the suit: its settings, plus eye and mouth state (library indices) once read or written. */
export type Known = Partial<FlatSettings> & { eyeState?: number; mouthState?: number };
const get = <K extends keyof FlatSettings>(known: Known, key: K): FlatSettings[K] => (known[key] ?? DEFAULTS[key]) as FlatSettings[K];

/** A grouped setting's record, with its other fields from what is known. */
function groupWrite(name: keyof typeof GROUPS, s: Known): WriteOp {
  switch (name) {
    case 'displayEffect':
      return {
        name, verify: 'record',
        bytes: encodeDisplayEffect({
          mode: Math.max(0, EFFECTS.indexOf(get(s, 'effect'))), color1: rgbFromHex(get(s, 'led')), color2: rgbFromHex(get(s, 'led2')),
          thickness: toFirmware255(get(s, 'thickness')), speed: toFirmware255(get(s, 'speed')), direction: get(s, 'direction') === 'Reverse' ? 1 : 0,
        }),
      };
    case 'lighting':
      return {
        name, verify: 'record',
        bytes: encodeLighting({
          display: percent(get(s, 'displayBrightness')), horn: percent(get(s, 'horn')), cheek: percent(get(s, 'cheek')),
          cheekBg: rgbFromHex(get(s, 'cheekColor')), cheekFade: rgbFromHex(get(s, 'sparkle')),
        }),
      };

    case 'faceSizes':
      return { name, bytes: encodeFaceSizes([get(s, 'faceEye'), get(s, 'faceMouth'), get(s, 'faceNose')]) };
    case 'motionEnableFlags':
      return { name, bytes: encodeMotionFlags({ tap: get(s, 'tap'), petting: get(s, 'petting'), tilt: get(s, 'tilt'), upsideDown: get(s, 'upsideDown'), boop: get(s, 'boop') }) };
    case 'visemeSettings':
      return {
        name, verify: name,
        bytes: encodeVisemeSettings({ threshold: get(s, 'gate'), gain: get(s, 'size'), response: Math.max(0, RESPONSES.indexOf(get(s, 'response'))) }),
      };
    case 'visemeScales':
      return { name, verify: name, bytes: encodeVisemeScales(VISEMES.map(key => scaleToWire(get(s, key)))) };
  }
}

/** Eye or mouth through Face state, with the other half as last read or written (0, the neutral face, before that). */
function faceWrite(part: 'eyeState' | 'mouthState', value: number, known: Known): WriteOp[] {
  const face = { eyeState: known.eyeState ?? 0, mouthState: known.mouthState ?? 0, [part]: value };
  return [{ name: 'faceState', verify: 'record', bytes: encodeFaceState({ eye: face.eyeState, mouth: face.mouthState }) }];
}

/** A single-key setting's write, or null when the setting stays in the panel (manual glitch strength). */
function singleWrite(key: keyof FlatSettings, s: Known): WriteOp | null {
  switch (key) {
    case 'lipEnabled': return { name: 'viseme', bytes: bool(get(s, key)) };
    case 'tapSensitivity': return { name: 'tapSensitivity', bytes: u8(get(s, key)) };
    case 'glitchIntensity': return { name: 'glitchIntensity', bytes: u8(get(s, key)) };
    case 'fan': return { name: 'fanSpeed', bytes: u8(get(s, key)) };
    default: return null;
  }
}

/**
 * The GATT writes for one app change, in a fixed order. `known` is everything the panel knows about the
 * device's settings (read values plus earlier writes); grouped records take their other fields from it.
 * Blink and Hearts have no characteristic: they return no writes (the preview still plays them).
 */
export function planWrites(change: DeviceWrite, known: Known): WriteOp[] {
  switch (change.setting) {
    case 'eyeState': return faceWrite('eyeState', change.value, known);
    case 'mouthState': return faceWrite('mouthState', change.value, known);
    case 'lipSync': return [{ name: 'viseme', bytes: bool(change.value) }];
    case 'slots': return [{ name: 'slotMachineEnable', bytes: bool(change.value) }];
    case 'spin': return [{ name: 'slotMachineSpin', bytes: u8(1) }];
    case 'recenter': return [{ name: 'orientationRecenter', bytes: u8(1) }];
    case 'reaction': return change.value === 'glitch' ? [{ name: 'glitchTrigger', bytes: u8(get(known, 'glitchStrength')) }] : [];
    case 'config': {
      const now: Known = { ...known, ...change.changes as Known };
      const ops: WriteOp[] = [];
      const groups = new Set<keyof typeof GROUPS>();
      for (const key of Object.keys(change.changes) as (keyof FlatSettings)[]) {
        const group = (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).find(name => (GROUPS[name] as readonly string[]).includes(key));
        if (group) groups.add(group);
        else {
          const op = singleWrite(key, now);
          if (op) ops.push(op);
        }
      }
      for (const group of groups) ops.push(groupWrite(group, now));
      return ops;
    }
  }
}

/** What a settings read produced: panel values, the face state and slot machine. */
export interface ReadResult {
  values: Partial<FlatSettings>;
  eyeState?: number;
  mouthState?: number;
  slots?: boolean;
  /** Face sizes were readable as 3 bytes (vector-face firmware). */
  faceSizes: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Turn the raw values read from the suit into panel values. A characteristic that fails to decode is skipped. */
export function decodeRead(raw: Partial<Record<CharacteristicName, DataView>>): ReadResult {
  const values: Partial<FlatSettings> = {};
  const result: ReadResult = { values, faceSizes: false };
  const take = (name: CharacteristicName, apply: (view: DataView) => void) => {
    const view = raw[name];
    if (!view) return;
    try { apply(view); } catch { /* malformed: keep the panel default */ }
  };
  take('slotMachineEnable', v => { result.slots = readU8(v) !== 0; });
  take('viseme', v => { values.lipEnabled = readU8(v) !== 0; });
  take('motionEnableFlags', v => { Object.assign(values, decodeMotionFlags(v)); });
  take('tapSensitivity', v => { values.tapSensitivity = clamp(readU8(v), 0, 100); });
  take('glitchIntensity', v => { values.glitchIntensity = clamp(readU8(v), 0, 100); });
  take('fanSpeed', v => { values.fan = clamp(readU8(v), 0, 100); });
  take('faceSizes', v => {
    const sizes = decodeFaceSizes(v);
    if (!sizes) return;
    result.faceSizes = true;
    [values.faceEye, values.faceMouth, values.faceNose] = sizes;
  });
  take('visemeSettings', v => {
    const s = decodeVisemeSettings(v);
    values.gate = Math.round(s.threshold);
    values.size = Math.round(s.gain * 100) / 100;
    const response = RESPONSES[s.response];
    if (response) values.response = response;
  });
  take('visemeScales', v => { decodeVisemeScales(v).forEach((n, i) => { values[VISEMES[i]!] = scaleFromWire(n); }); });
  take('faceState', v => { const r = decodeFaceState(v); result.eyeState = r.eye; result.mouthState = r.mouth; });
  take('displayEffect', v => {
    const r = decodeDisplayEffect(v);
    const effect = EFFECTS[r.mode];
    if (effect) values.effect = effect;
    values.led = hexFromRgb(r.color1);
    values.led2 = hexFromRgb(r.color2);
    values.thickness = clamp(fromFirmware255(r.thickness), 1, 100);
    values.speed = fromFirmware255(r.speed);
    values.direction = r.direction ? 'Reverse' : 'Forward';
  });
  take('lighting', v => {
    const r = decodeLighting(v);
    Object.assign(values, { displayBrightness: r.display, horn: r.horn, cheek: r.cheek, cheekColor: hexFromRgb(r.cheekBg), sparkle: hexFromRgb(r.cheekFade) });
  });
  return result;
}

/** Characteristics read for the settings: the root controller's order, with the grouped records in place of what they group. */
export const READ_ORDER: readonly CharacteristicName[] = [
  'faceState', 'viseme', 'slotMachineEnable', 'lighting', 'displayEffect',
  'motionEnableFlags', 'tapSensitivity', 'boopCalibration', 'glitchIntensity', 'fanSpeed', 'faceSizes', 'visemeSettings', 'visemeScales',
];
