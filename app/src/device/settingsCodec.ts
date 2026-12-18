import { EFFECTS, RESPONSES, SETTINGS_DEFAULTS, VISEMES, type FlatSettings } from '../state/defaults';
import {
  bool, decodeColor, decodeFaceSizes, decodeMotionFlags, decodeVisemeScales, decodeVisemeSettings, encodeColor, encodeFaceSizes,
  encodeMotionFlags, encodeVisemeScales, encodeVisemeSettings, fromFirmware255, MOTION_BITS, readU8, scaleFromWire, scaleToWire,
  toFirmware255, u8, type CharacteristicName,
} from './protocol';
import type { DeviceWrite } from './types';

// The app's settings ↔ KMMX characteristics. The panel's controls are the mockup's (state/defaults.ts);
// this maps each one to the bytes the root controller writes (src/core/control.js, src/core/viseme.js).

/** One GATT write. `verify` reads the value back, as the root controller does for lip-sync tuning. */
export interface WriteOp {
  name: CharacteristicName;
  bytes: Uint8Array<ArrayBuffer>;
  verify?: 'visemeSettings' | 'visemeScales';
}

const DEFAULTS: FlatSettings = { ...SETTINGS_DEFAULTS.display, ...SETTINGS_DEFAULTS.lip, ...SETTINGS_DEFAULTS.motion, ...SETTINGS_DEFAULTS.cooling };

/** Settings that are written as one record: a change to any key writes the whole group. */
const GROUPS = {
  faceSizes: ['faceEye', 'faceMouth', 'faceNose'],
  motionEnableFlags: MOTION_BITS,
  visemeSettings: ['gate', 'size', 'response'],
  visemeScales: VISEMES,
} as const satisfies Partial<Record<CharacteristicName, readonly (keyof FlatSettings)[]>>;

type Known = Partial<FlatSettings>;
const get = <K extends keyof FlatSettings>(known: Known, key: K): FlatSettings[K] => (known[key] ?? DEFAULTS[key]) as FlatSettings[K];

function groupWrite(name: keyof typeof GROUPS, s: Known): WriteOp {
  switch (name) {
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

/** A single-key setting's write, or null when the setting stays in the panel (manual glitch strength). */
function singleWrite(key: keyof FlatSettings, s: Known): WriteOp | null {
  switch (key) {
    case 'displayBrightness': return { name: 'displayBrightness', bytes: u8(get(s, key)) };
    case 'horn': return { name: 'hornLedBrightness', bytes: u8(get(s, key)) };
    case 'cheek': return { name: 'cheekPanelBrightness', bytes: u8(toFirmware255(get(s, key))) };
    case 'cheekColor': return { name: 'cheekBgColor', bytes: encodeColor(get(s, key)) };
    case 'sparkle': return { name: 'cheekFadeColor', bytes: encodeColor(get(s, key)) };
    case 'led': return { name: 'displayEffectColor1', bytes: encodeColor(get(s, key)) };
    case 'led2': return { name: 'displayEffectColor2', bytes: encodeColor(get(s, key)) };
    case 'effect': return { name: 'displayColorMode', bytes: u8(Math.max(0, EFFECTS.indexOf(get(s, key)))) };
    case 'thickness': return { name: 'displayEffectOption1', bytes: u8(toFirmware255(get(s, key))) };
    case 'speed': return { name: 'displayEffectOption2', bytes: u8(toFirmware255(get(s, key))) };
    case 'direction': return { name: 'displayEffectOption3', bytes: bool(get(s, key) === 'Reverse') };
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
    case 'eyeState': return [{ name: 'eyeState', bytes: u8(change.value) }];
    case 'mouthState': return [{ name: 'mouthState', bytes: u8(change.value) }];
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
  take('eyeState', v => { result.eyeState = readU8(v); });
  take('mouthState', v => { result.mouthState = readU8(v); });
  take('slotMachineEnable', v => { result.slots = readU8(v) !== 0; });
  take('viseme', v => { values.lipEnabled = readU8(v) !== 0; });
  take('displayBrightness', v => { values.displayBrightness = clamp(readU8(v), 0, 100); });
  take('hornLedBrightness', v => { values.horn = clamp(readU8(v), 0, 100); });
  take('cheekPanelBrightness', v => { values.cheek = fromFirmware255(readU8(v)); });
  take('cheekBgColor', v => { values.cheekColor = decodeColor(v); });
  take('cheekFadeColor', v => { values.sparkle = decodeColor(v); });
  take('displayColorMode', v => { const effect = EFFECTS[readU8(v)]; if (effect) values.effect = effect; });
  take('displayEffectColor1', v => { values.led = decodeColor(v); });
  take('displayEffectColor2', v => { values.led2 = decodeColor(v); });
  take('displayEffectOption1', v => { values.thickness = clamp(fromFirmware255(readU8(v)), 1, 100); });
  take('displayEffectOption2', v => { values.speed = fromFirmware255(readU8(v)); });
  take('displayEffectOption3', v => { values.direction = readU8(v) ? 'Reverse' : 'Forward'; });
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
  return result;
}

/** Characteristics read for the settings, in the root controller's order (readFaceState, readSettingsState, viseme client). */
export const READ_ORDER: readonly CharacteristicName[] = [
  'eyeState', 'viseme', 'mouthState', 'slotMachineEnable',
  'displayBrightness', 'hornLedBrightness', 'cheekPanelBrightness', 'cheekBgColor', 'cheekFadeColor', 'displayColorMode',
  'displayEffectColor1', 'displayEffectColor2', 'displayEffectOption1', 'displayEffectOption2', 'displayEffectOption3',
  'motionEnableFlags', 'tapSensitivity', 'glitchIntensity', 'fanSpeed', 'faceSizes', 'visemeSettings', 'visemeScales',
];
