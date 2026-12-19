import { decodeBoop, decodeBoopTelemetry } from './boop';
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

class Unexpected extends Error {}
const need = (v: DataView, length: number, exact = true) => {
  if (exact ? v.byteLength !== length : v.byteLength < length) throw new Unexpected();
};
/** A record's version byte: anything else is a layout this panel can't read. */
const version = (v: DataView, expected: number) => {
  if (v.getUint8(0) !== expected) throw new Error('Version ' + v.getUint8(0));
};
const u8 = (v: DataView) => { need(v, 1, false); return v.getUint8(0); };
/** A uint8 shown by its meaning; a value without one shows as the number. */
const named = (names: readonly string[]): Format => v => { const n = u8(v); return names[n] ?? String(n); };
const onOff = named(['Off', 'On']);
const plain: Format = v => String(u8(v));
const rgb: Format = v => { need(v, 3, false); return '#' + [0, 1, 2].map(i => v.getUint8(i).toString(16).padStart(2, '0')).join('').toUpperCase(); };
const deg = (n: number) => (Math.round(n * 10) / 10 || 0).toFixed(1).replace('-', '−') + '°';
const two = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const list = (values: readonly (string | number)[]) => values.join(' · ');
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const MOTION_NAMES: Record<(typeof MOTION_BITS)[number], string> = { tap: 'tap', petting: 'petting', tilt: 'tilt', upsideDown: 'upside down', boop: 'boop' };

const FORMATS: Partial<Record<CharacteristicName, Format>> = {
  firmwareCommit: v => new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) || 'Empty',
  viseme: onOff,
  slotMachineEnable: onOff,
  motionEnableFlags: v => {
    const bits = u8(v);
    const on = MOTION_BITS.filter((_, i) => bits & (1 << i)).map(key => MOTION_NAMES[key]);
    return on.length ? capital(on.join(', ')) : 'None';
  },
  tapSensitivity: plain,
  boopTelemetry: v => {
    need(v, 6);
    version(v, 1);
    const { status, mm, error, proximity } = decodeBoopTelemetry(v);
    if (!status) return 'No VL6180X detected';
    return list([['Unavailable', mm + ' mm', 'Range error ' + error, 'Stale'][status] ?? 'Status ' + status, 'Proximity ' + proximity]);
  },
  boopCalibration: v => {
    need(v, 20);
    version(v, 1);
    const { status, mm, error, proximity, settings, calibrated, dirty } = decodeBoop(v);
    if (!status) return 'No VL6180X detected';
    const reading = ['Unavailable', mm + ' mm', 'Range error ' + error, 'Stale'][status] ?? 'Status ' + status;
    return list([reading, 'Proximity ' + proximity, 'Empty ' + settings.empty + ' mm', 'Touch ' + settings.touch + ' mm',
      'Release ' + settings.release, 'Activation ' + settings.activation, 'Full ' + settings.full,
      (calibrated ? 'Calibrated' : 'Factory') + (dirty ? ' (unsaved)' : '')]);
  },
  glitchIntensity: plain,
  fanSpeed: plain,
  faceSizes: v => { need(v, 3); return list([0, 1, 2].map(i => v.getUint8(i))); },
  displayFps: v => { need(v, 2, false); return v.getUint8(0) + ' / ' + v.getUint8(1); },
  orientation: v => {
    need(v, 10);
    version(v, 2);
    const status = v.getUint8(1);
    if (status === 2) return deg(v.getFloat32(2, true)) + ' ' + deg(v.getFloat32(6, true));
    return ['Unsupported', 'Unavailable'][status] ?? 'Status ' + status;
  },
  faceState: v => { need(v, 3); version(v, 1); return list([EYES[v.getUint8(1)] ?? v.getUint8(1), MOUTHS[v.getUint8(2)] ?? v.getUint8(2)]); },
  lighting: v => {
    need(v, 10);
    version(v, 1);
    return list([v.getUint8(1), v.getUint8(2), v.getUint8(3), rgb(new DataView(v.buffer, v.byteOffset + 4, 3)), rgb(new DataView(v.buffer, v.byteOffset + 7, 3))]);
  },
  displayEffect: v => {
    need(v, 11);
    version(v, 1);
    return list([
      EFFECTS[v.getUint8(1)] ?? v.getUint8(1), rgb(new DataView(v.buffer, v.byteOffset + 2, 3)), rgb(new DataView(v.buffer, v.byteOffset + 5, 3)),
      v.getUint8(8), v.getUint8(9), ['Normal', 'Inverted'][v.getUint8(10)] ?? v.getUint8(10),
    ]);
  },
  visemeScores: v => { need(v, 5); return list([0, 1, 2, 3, 4].map(i => v.getUint8(i))); },
  visemeStatus: v => {
    need(v, 16);
    version(v, 3);
    const parts = [v.getUint8(9) ? 'Open' : 'Closed', VISEMES[v.getUint8(10)] ?? 'Shape ' + v.getUint8(10), v.getUint8(11) + '/60', 'RMS ' + Math.round(v.getFloat32(5, true) * 10) / 10];
    // Only what needs attention: settings not yet applied, a mic fault, a rejected write.
    if (v.getUint16(1, true) !== v.getUint16(3, true)) parts.push('Applying');
    const mic = v.getUint8(14);
    if (mic) parts.push(['', 'Mic read error', 'Mic init error'][mic] ?? 'Mic ' + mic);
    const result = v.getUint8(15);
    if (result) parts.push(({ 1: 'Invalid', 3: 'Audio error' } as Record<number, string>)[result] ?? 'Result ' + result);
    return list(parts);
  },
  visemeSettings: v => {
    need(v, 10);
    version(v, 2);
    const response = v.getUint8(9);
    return list([Math.round(v.getFloat32(1, true) * 100) / 100, two(v.getFloat32(5, true)) + '×', RESPONSES[response] ?? 'Response ' + response]);
  },
  visemeScales: v => {
    if (v.byteLength === 5) return list([0, 1, 2, 3, 4].map(i => v.getUint8(i))) + ' (old firmware)';
    need(v, 11);
    version(v, 2);
    return list([0, 1, 2, 3, 4].map(i => v.getUint16(1 + i * 2, true)));
  },
};

/** Readable characteristics, in the order Bluetooth details lists them. Write-only commands are left out. */
export const BLE_ROWS: readonly (readonly [name: CharacteristicName, label: string])[] = [
  ['firmwareCommit', 'Firmware commit'],
  ['faceState', 'Face state (eye, mouth)'],
  ['lighting', 'Lighting (display, horn, cheek, background, sparkle)'],
  ['displayEffect', 'Display effect (mode, color 1, color 2, thickness, speed, direction)'],
  ['viseme', 'Lip sync'],
  ['slotMachineEnable', 'Slot machine enable'],
  ['motionEnableFlags', 'Motion enable flags'],
  ['tapSensitivity', 'Tap sensitivity'],
  ['boopCalibration', 'Boop calibration'],
  ['boopTelemetry', 'Boop telemetry'],
  ['glitchIntensity', 'Glitch intensity'],
  ['fanSpeed', 'Fan speed'],
  ['faceSizes', 'Face sizes (eye, mouth, nose)'],
  ['visemeSettings', 'Viseme settings (threshold, gain, response)'],
  ['visemeScales', 'Viseme scale factors (AH EE OH OO TH)'],
  ['displayFps', 'Display FPS (measured / target)'],
  ['orientation', 'Orientation (pitch, roll)'],
  ['visemeScores', 'Viseme scores (AH EE OH OO TH)'],
  ['visemeStatus', 'Viseme status (gate, shape, opening, RMS)'],
];

const NOTIFYING: readonly CharacteristicName[] = ['boopTelemetry', 'displayFps', 'orientation', 'visemeScores', 'visemeStatus'];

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

/** One row per readable characteristic that has carried a value: its meaning, plus the bytes as sent. */
export function bleRowViews(raw: RawValues): BleRowView[] {
  return BLE_ROWS.flatMap(([name, label]) => {
    const entry = raw.get(name);
    if (!entry) return [];
    const view = new DataView(entry.bytes.buffer, entry.bytes.byteOffset, entry.bytes.byteLength);
    let value: string;
    try {
      value = FORMATS[name]!(view);
    } catch (error) {
      value = error instanceof Unexpected ? 'Unexpected ' + entry.bytes.byteLength + (entry.bytes.byteLength === 1 ? ' byte' : ' bytes') : 'Unknown ' + (error as Error).message.toLowerCase();
    }
    return [{ name, label, uuid: UUIDS[name] + (NOTIFYING.includes(name) ? ' · notify' : ''), value, bytes: hex(entry.bytes) || '(none)', source: entry.source }];
  });
}
