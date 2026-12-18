import { EFFECTS, EYES, MOUTHS, RESPONSES, VISEMES } from '../state/defaults';
import { hex, MOTION_BITS, UUIDS, type CharacteristicName } from './protocol';

// The bytes each characteristic last carried, and how Device information › Bluetooth details shows them:
// the firmware's own units (BLE_INTERFACE.md), never the panel's, with the bytes in hex underneath.

/** Where the bytes came from: a read, a notification, or the panel's own write (not read back yet). */
export type RawSource = 'read' | 'notify' | 'write';
export interface RawValue {
  bytes: Uint8Array;
  source: RawSource;
}
export type RawValues = ReadonlyMap<CharacteristicName, RawValue>;

export const copyBytes = (data: DataView | Uint8Array): Uint8Array =>
  data instanceof Uint8Array ? data.slice() : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));

type Format = (v: DataView) => string;

const SHAPES = ['AH', 'EE', 'OH', 'OO', 'TH'];
const MOTION_NAMES: Record<(typeof MOTION_BITS)[number], string> = { tap: 'tap', petting: 'petting', tilt: 'tilt', upsideDown: 'upside down', boop: 'boop' };

class Unexpected extends Error {}
const need = (v: DataView, length: number, exact = true) => {
  if (exact ? v.byteLength !== length : v.byteLength < length) throw new Unexpected();
};
const u8 = (v: DataView) => { need(v, 1, false); return v.getUint8(0); };
/** A uint8 with its meaning from a list, when the list has it. */
const named = (names: readonly string[]): Format => v => { const n = u8(v); return names[n] ? n + ' (' + names[n] + ')' : String(n); };
const onOff: Format = v => { const n = u8(v); return n + (n === 0 ? ' (off)' : n === 1 ? ' (on)' : ''); };
const plain: Format = v => String(u8(v));
const rgb: Format = v => { need(v, 3, false); return '#' + [0, 1, 2].map(i => v.getUint8(i).toString(16).padStart(2, '0')).join('').toUpperCase(); };
const deg = (n: number) => (Math.round(n * 10) / 10 || 0).toFixed(1) + '°';

const FORMATS: Partial<Record<CharacteristicName, Format>> = {
  firmwareCommit: v => new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) || '(empty)',
  eyeState: named(EYES),
  displayBrightness: plain,
  viseme: onOff,
  mouthState: named(MOUTHS),
  slotMachineEnable: onOff,
  hornLedBrightness: plain,
  cheekPanelBrightness: plain,
  cheekBgColor: rgb,
  cheekFadeColor: rgb,
  displayColorMode: named(EFFECTS),
  displayEffectColor1: rgb,
  displayEffectColor2: rgb,
  displayEffectOption1: plain,
  displayEffectOption2: plain,
  displayEffectOption3: v => { const n = u8(v); return n + (n === 0 ? ' (normal)' : n === 1 ? ' (inverted)' : ''); },
  motionEnableFlags: v => {
    const bits = u8(v);
    const on = MOTION_BITS.filter((_, i) => bits & (1 << i)).map(key => MOTION_NAMES[key]);
    return '0x' + bits.toString(16).toUpperCase().padStart(2, '0') + ' (' + (on.join(', ') || 'none') + ')';
  },
  tapSensitivity: plain,
  glitchIntensity: plain,
  fanSpeed: plain,
  faceSizes: v => { need(v, 3); return 'eye ' + v.getUint8(0) + ' · mouth ' + v.getUint8(1) + ' · nose ' + v.getUint8(2); },
  displayFps: v => { need(v, 2, false); return v.getUint8(0) + ' of ' + v.getUint8(1) + ' fps'; },
  orientation: v => {
    need(v, 10);
    const status = v.getUint8(1);
    const head = 'v' + v.getUint8(0) + ' · ';
    if (status === 2) return head + 'ready · pitch ' + deg(v.getFloat32(2, true)) + ' · roll ' + deg(v.getFloat32(6, true));
    return head + (['unsupported', 'unavailable'][status] ?? 'status ' + status);
  },
  visemeScores: v => { need(v, 5); return SHAPES.map((shape, i) => shape + ' ' + v.getUint8(i)).join(' · '); },
  visemeStatus: v => {
    need(v, 16);
    const mic = ['ready', 'read error', 'init error'][v.getUint8(14)] ?? String(v.getUint8(14));
    const result = ({ 0: 'OK', 1: 'invalid', 3: 'audio error' } as Record<number, string>)[v.getUint8(15)] ?? String(v.getUint8(15));
    return [
      'v' + v.getUint8(0),
      'gate ' + (v.getUint8(9) ? 'open' : 'closed'),
      'shape ' + (SHAPES[v.getUint8(10)] ?? v.getUint8(10)),
      'opening ' + v.getUint8(11) + '/60',
      'RMS ' + (Math.round(v.getFloat32(5, true) * 10) / 10),
      'revision ' + v.getUint16(1, true) + '/' + v.getUint16(3, true),
      'mic ' + mic,
      'result ' + result,
    ].join(' · ');
  },
  visemeSettings: v => {
    need(v, 10);
    const response = v.getUint8(9);
    return 'v' + v.getUint8(0) + ' · threshold ' + Math.round(v.getFloat32(1, true) * 100) / 100 + ' · gain '
      + (Math.round(v.getFloat32(5, true) * 100) / 100) + ' · response ' + response + (RESPONSES[response] ? ' (' + RESPONSES[response] + ')' : '');
  },
  visemeScales: v => {
    if (v.byteLength === 5) return SHAPES.map((shape, i) => shape + ' ' + v.getUint8(i)).join(' · ') + ' (legacy)';
    need(v, 11);
    return 'v' + v.getUint8(0) + ' · ' + VISEMES.map((shape, i) => shape + ' ' + v.getUint16(1 + i * 2, true)).join(' · ');
  },
};

/** Readable characteristics, in the order Bluetooth details lists them. Write-only commands are left out. */
export const BLE_ROWS: readonly (readonly [name: CharacteristicName, label: string])[] = [
  ['firmwareCommit', 'Firmware commit'],
  ['eyeState', 'Eye state'],
  ['displayBrightness', 'Display brightness'],
  ['viseme', 'Lip sync'],
  ['mouthState', 'Mouth state'],
  ['slotMachineEnable', 'Slot machine enable'],
  ['hornLedBrightness', 'Horn brightness'],
  ['cheekPanelBrightness', 'Cheek panel brightness'],
  ['cheekBgColor', 'Cheek background color'],
  ['cheekFadeColor', 'Cheek sparkle color'],
  ['displayColorMode', 'Display color mode'],
  ['displayEffectColor1', 'Display effect color 1'],
  ['displayEffectColor2', 'Display effect color 2'],
  ['displayEffectOption1', 'Display effect option 1'],
  ['displayEffectOption2', 'Display effect option 2'],
  ['displayEffectOption3', 'Display effect option 3'],
  ['motionEnableFlags', 'Motion enable flags'],
  ['tapSensitivity', 'Tap sensitivity'],
  ['glitchIntensity', 'Glitch intensity'],
  ['fanSpeed', 'Fan speed'],
  ['faceSizes', 'Face sizes'],
  ['visemeSettings', 'Viseme settings'],
  ['visemeScales', 'Viseme scale factors'],
  ['displayFps', 'Display FPS'],
  ['orientation', 'Orientation'],
  ['visemeScores', 'Viseme scores'],
  ['visemeStatus', 'Viseme status'],
];

const NOTIFYING: readonly CharacteristicName[] = ['displayFps', 'orientation', 'visemeScores', 'visemeStatus'];

export interface BleRowView {
  name: CharacteristicName;
  label: string;
  uuid: string;
  /** The value in the firmware's units, or a note when the bytes don't match the format. */
  value: string;
  /** The bytes in hex, "02 00 00 50 41". */
  bytes: string;
  source: RawSource;
}

/** One row per readable characteristic that has carried a value, decoded from its bytes. */
export function bleRowViews(raw: RawValues): BleRowView[] {
  return BLE_ROWS.flatMap(([name, label]) => {
    const entry = raw.get(name);
    if (!entry) return [];
    const view = new DataView(entry.bytes.buffer, entry.bytes.byteOffset, entry.bytes.byteLength);
    let value: string;
    try {
      value = FORMATS[name]!(view);
    } catch {
      value = 'Unexpected ' + entry.bytes.byteLength + (entry.bytes.byteLength === 1 ? ' byte' : ' bytes');
    }
    return [{ name, label, uuid: UUIDS[name] + (NOTIFYING.includes(name) ? ' · notify' : ''), value, bytes: hex(entry.bytes) || '(none)', source: entry.source }];
  });
}
