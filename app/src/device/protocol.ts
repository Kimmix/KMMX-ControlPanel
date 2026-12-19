// KMMX GATT protocol: UUIDs, encoders and decoders, as the working root controller uses them.
// Ported from src/config/ble-config.js (UUIDs), src/core/ble.js (characteristic list, reads),
// src/core/control.js (value encodings), src/core/viseme.js (viseme settings, status, scales),
// src/core/orientation.js (orientation v2) and BLE_INTERFACE.md. Where the two disagree the root
// code wins; app/docs/HANDOFF.md › Live hardware lists the differences.
//
// Pure functions only: no Web Bluetooth calls here, so every byte layout is unit-tested.

export const SERVICE_UUID = 'c1449275-bf34-40ab-979d-e34a1fdbb129';
/** The advertised name of the firmware (BLE_INTERFACE.md › Overview). */
export const ADVERTISED_NAME = 'KMMX-Fursuit';

/** Every characteristic the root controller discovers (src/config/ble-config.js). */
export const UUIDS = {
  boopTelemetry: 'edefd0f6-9848-48a3-bddf-e31a42a016f7',
  boopCalibration: '63fd1f40-2748-4c99-9f24-5870b254bd01',
  viseme: '493d06f3-0fa0-4a90-88f1-ebaed0da9b80',
  reboot: 'e5f6a7b8-c9d0-4e5f-a0b1-2c3d4e5f6a7b',
  firmwareCommit: 'b9725d09-7546-4e0b-9b91-486e25012a02',
  slotMachineEnable: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f5',
  slotMachineSpin: 'b9725d0a-7546-4e0b-9b91-486e25012a02',
  orientationRecenter: 'b9725d0b-7546-4e0b-9b91-486e25012a02',
  glitchTrigger: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f1',
  motionEnableFlags: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f2',
  tapSensitivity: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f3',
  glitchIntensity: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f4',
  fanSpeed: 'f1f2f3f4-a1a2-4b1b-c1c2-d1d2d3d4d5f1',
  faceSizes: 'b9725d08-7546-4e0b-9b91-486e25012a02',
  visemeSettings: 'b9725d01-7546-4e0b-9b91-486e25012a02',
  visemeScales: 'b9725d06-7546-4e0b-9b91-486e25012a02',
  visemeScores: 'b9725d05-7546-4e0b-9b91-486e25012a02',
  visemeStatus: 'b9725d03-7546-4e0b-9b91-486e25012a02',
  orientation: 'b9725d04-7546-4e0b-9b91-486e25012a02',
  displayFps: 'b9725d07-7546-4e0b-9b91-486e25012a02',
  // Grouped records (BLE_INTERFACE.md › Grouped records). Firmware 3.0 removed the 13 characteristics they
  // group (eye and mouth state, the brightnesses, cheek colours, colour mode, effect colours and options).
  displayEffect: 'b9725d0c-7546-4e0b-9b91-486e25012a02',
  lighting: 'b9725d0d-7546-4e0b-9b91-486e25012a02',
  faceState: 'b9725d0e-7546-4e0b-9b91-486e25012a02',
} as const;

export type CharacteristicName = keyof typeof UUIDS;
export const CHARACTERISTICS = Object.keys(UUIDS) as CharacteristicName[];

/**
 * Pairing fails without these. The grouped records carry the face, lighting and effect: firmware before 3.0
 * lacks them and cannot be used with this panel.
 */
export const REQUIRED: readonly CharacteristicName[] = ['faceState', 'lighting', 'displayEffect', 'viseme', 'reboot'];
/** Required characteristics that only firmware 3.0 has: missing, they mean the firmware needs updating. */
export const RECORD_NAMES: readonly CharacteristicName[] = ['faceState', 'lighting', 'displayEffect'];
/** Optional characteristics whose absence is expected and not "outdated firmware" (src/core/ble.js). */
export const HARDWARE_OPTIONAL: readonly CharacteristicName[] = ['fanSpeed', 'firmwareCommit', 'boopCalibration', 'boopTelemetry'];


// ---- Plain values -------------------------------------------------------------------------------

export const u8 = (value: number): Uint8Array<ArrayBuffer> => Uint8Array.of(Math.max(0, Math.min(255, Math.round(value))));
export const bool = (on: boolean): Uint8Array<ArrayBuffer> => Uint8Array.of(on ? 1 : 0);

/** First byte of a value, or throws on an empty one. */
export function readU8(view: DataView): number {
  if (view.byteLength < 1) throw new Error('Empty value');
  return view.getUint8(0);
}

/** 0–100 in the panel, 0–255 on the suit (effect thickness and speed in Display effect). */
export const toFirmware255 = (percent: number) => Math.round(Math.max(0, Math.min(100, percent)) * 255 / 100);
export const fromFirmware255 = (value: number) => Math.round(value * 100 / 255);

export function encodeColor(hex: string): Uint8Array<ArrayBuffer> {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error('Invalid colour ' + hex);
  return Uint8Array.of(parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16));
}

export function decodeColor(view: DataView): string {
  if (view.byteLength < 3) throw new Error('Invalid colour value');
  return '#' + [0, 1, 2].map(i => view.getUint8(i).toString(16).padStart(2, '0')).join('');
}

/** Motion Enable Flags: bit 0 tap, 1 petting, 2 tilt, 3 upside-down, 4 boop. */
export const MOTION_BITS = ['tap', 'petting', 'tilt', 'upsideDown', 'boop'] as const;
export type MotionFlag = (typeof MOTION_BITS)[number];

export function encodeMotionFlags(flags: Readonly<Record<MotionFlag, boolean>>): Uint8Array<ArrayBuffer> {
  return Uint8Array.of(MOTION_BITS.reduce((bits, key, i) => bits | (flags[key] ? 1 << i : 0), 0));
}

export function decodeMotionFlags(view: DataView): Record<MotionFlag, boolean> {
  const bits = readU8(view);
  return Object.fromEntries(MOTION_BITS.map((key, i) => [key, (bits & (1 << i)) !== 0])) as Record<MotionFlag, boolean>;
}

// ---- Face sizes (3 bytes: eye, mouth, nose, 50–200 %) --------------------------------------------

export function encodeFaceSizes(sizes: readonly [number, number, number]): Uint8Array<ArrayBuffer> {
  if (!sizes.every(size => Number.isFinite(size) && size >= 50 && size <= 200)) throw new Error('Invalid face sizes');
  return Uint8Array.from(sizes.map(size => Math.round(size)));
}

export function decodeFaceSizes(view: DataView): [number, number, number] | null {
  if (view.byteLength !== 3) return null;
  return [view.getUint8(0), view.getUint8(1), view.getUint8(2)];
}

// ---- Grouped records v1 (BLE_INTERFACE.md › Grouped records) -------------------------------------
// Byte 0 is the version, exactly 1. Every field is one byte; colours are [R, G, B].

type Rgb = readonly [number, number, number];
const isByte = (n: number, max = 255) => Number.isInteger(n) && n >= 0 && n <= max;
const rgbOf = (view: DataView, at: number): [number, number, number] => [view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2)];
const checkRecord = (view: DataView, length: number) => {
  if (view.byteLength !== length || view.getUint8(0) !== 1) throw new Error('Invalid record');
};

/** Display effect: colour mode, two colours, thickness and speed (0–255) and direction (0 normal, 1 inverted). */
export interface DisplayEffectRecord { mode: number; color1: Rgb; color2: Rgb; thickness: number; speed: number; direction: 0 | 1 }

export function encodeDisplayEffect(r: DisplayEffectRecord): Uint8Array<ArrayBuffer> {
  const fields = [r.mode, ...r.color1, ...r.color2, r.thickness, r.speed];
  if (!fields.every(n => isByte(n)) || (r.direction !== 0 && r.direction !== 1)) throw new Error('Invalid display effect');
  return Uint8Array.of(1, ...fields, r.direction);
}

export function decodeDisplayEffect(view: DataView): DisplayEffectRecord {
  checkRecord(view, 11);
  const direction = view.getUint8(10);
  if (direction > 1) throw new Error('Invalid display effect');
  return { mode: view.getUint8(1), color1: rgbOf(view, 2), color2: rgbOf(view, 5), thickness: view.getUint8(8), speed: view.getUint8(9), direction: direction as 0 | 1 };
}

/** Lighting: display, horn and cheek brightness (all 0–100 here) and the two cheek colours. */
export interface LightingRecord { display: number; horn: number; cheek: number; cheekBg: Rgb; cheekFade: Rgb }

export function encodeLighting(r: LightingRecord): Uint8Array<ArrayBuffer> {
  if (![r.display, r.horn, r.cheek].every(n => isByte(n, 100)) || ![...r.cheekBg, ...r.cheekFade].every(n => isByte(n))) throw new Error('Invalid lighting');
  return Uint8Array.of(1, r.display, r.horn, r.cheek, ...r.cheekBg, ...r.cheekFade);
}

/**
 * Brightness is percent of full (firmware 3.0 scales it). A value above 100 is clamped rather than rejected:
 * losing the whole record over one field would leave the panel's lighting unread.
 */
export function decodeLighting(view: DataView): LightingRecord {
  checkRecord(view, 10);
  const pct = (at: number) => Math.min(100, view.getUint8(at));
  return { display: pct(1), horn: pct(2), cheek: pct(3), cheekBg: rgbOf(view, 4), cheekFade: rgbOf(view, 7) };
}

/** Face state: eye and mouth state, as Eye State and Mouth State. */
export interface FaceStateRecord { eye: number; mouth: number }

export function encodeFaceState(r: FaceStateRecord): Uint8Array<ArrayBuffer> {
  if (!isByte(r.eye) || !isByte(r.mouth)) throw new Error('Invalid face state');
  return Uint8Array.of(1, r.eye, r.mouth);
}

export function decodeFaceState(view: DataView): FaceStateRecord {
  checkRecord(view, 3);
  return { eye: view.getUint8(1), mouth: view.getUint8(2) };
}

export const rgbFromHex = (hex: string): [number, number, number] => [...encodeColor(hex)] as [number, number, number];
export const hexFromRgb = (rgb: Rgb) => '#' + rgb.map(n => n.toString(16).padStart(2, '0')).join('');

/** Two values the same bytes (a record readback against what was written). */
export const sameBytes = (a: Uint8Array | DataView, b: Uint8Array | DataView) => hex(a) === hex(b);

// ---- Firmware commit (UTF-8, 12 hex digits, optional -dirty) -------------------------------------

export function decodeFirmwareCommit(view: DataView): string {
  const text = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return /^[0-9a-f]{12}(-dirty)?$/.test(text) ? text : 'Unavailable';
}

// ---- Display FPS (2 bytes: measured, target) -----------------------------------------------------

export function decodeFps(view: DataView): { fps: number; target: number } {
  if (view.byteLength < 2) throw new Error('Invalid FPS packet');
  return { fps: view.getUint8(0), target: view.getUint8(1) };
}

// ---- Viseme settings v2 (src/core/viseme.js) -----------------------------------------------------

export interface VisemeSettings {
  /** Noise gate: RMS opening threshold, 0–10000 (0: always open). */
  threshold: number;
  /** Mouth gain, 0.25–4. */
  gain: number;
  /** 0 Snappy, 1 Natural, 2 Smooth. */
  response: number;
}

export const THRESHOLD_MIN = 0;
export const THRESHOLD_MAX = 10000;

function validSettings(s: VisemeSettings): boolean {
  return Number.isFinite(s.threshold) && s.threshold >= THRESHOLD_MIN && s.threshold <= THRESHOLD_MAX
    && Number.isFinite(s.gain) && s.gain >= .25 && s.gain <= 4 && Number.isInteger(s.response) && s.response >= 0 && s.response <= 2;
}

export function encodeVisemeSettings(s: VisemeSettings): Uint8Array<ArrayBuffer> {
  if (!validSettings(s)) throw new Error('Invalid lip-sync settings');
  const view = new DataView(new ArrayBuffer(10));
  view.setUint8(0, 2);
  view.setFloat32(1, s.threshold, true);
  view.setFloat32(5, s.gain, true);
  view.setUint8(9, s.response);
  return new Uint8Array(view.buffer);
}

export function decodeVisemeSettings(view: DataView): VisemeSettings {
  if (view.byteLength !== 10 || view.getUint8(0) !== 2) throw new Error('Update your controller to adjust lip sync.');
  const s = { threshold: view.getFloat32(1, true), gain: view.getFloat32(5, true), response: view.getUint8(9) };
  if (!validSettings(s)) throw new Error('Invalid settings received. Reconnect to retry.');
  return s;
}

/** The settings as the firmware stores them (float32), for comparing a readback. */
export const sameVisemeSettings = (a: VisemeSettings, b: VisemeSettings) =>
  Math.fround(a.threshold) === Math.fround(b.threshold) && Math.fround(a.gain) === Math.fround(b.gain) && a.response === b.response;

// ---- Viseme status v3 (16 bytes) -----------------------------------------------------------------

export interface VisemeStatus {
  accepted: number;
  applied: number;
  /** Latest microphone RMS. */
  rms: number;
  gateOpen: boolean;
  /** 0 AH … 4 TH. */
  shape: number;
  /** Rendered opening, 0–60. */
  opening: number;
  /** 0 ready, 1 read error (recoverable), 2 init error (reboot required). */
  mic: 0 | 1 | 2;
  /** 0 OK, 1 invalid, 3 audio error. */
  result: number;
}

export function decodeVisemeStatus(v: DataView): VisemeStatus {
  if (v.byteLength !== 16 || v.getUint8(0) !== 3) throw new Error('Update your controller to adjust lip sync.');
  const s = {
    accepted: v.getUint16(1, true), applied: v.getUint16(3, true), rms: v.getFloat32(5, true),
    gate: v.getUint8(9), shape: v.getUint8(10), opening: v.getUint8(11), mic: v.getUint8(14), result: v.getUint8(15),
  };
  if (!Number.isFinite(s.rms) || s.rms < 0 || s.gate > 1 || s.shape > 4 || s.opening > 60 || s.mic > 2 || s.result > 6) {
    throw new Error('Invalid lip-sync status. Reconnect to retry.');
  }
  return { accepted: s.accepted, applied: s.applied, rms: s.rms, gateOpen: s.gate === 1, shape: s.shape, opening: s.opening, mic: s.mic as 0 | 1 | 2, result: s.result };
}

// ---- Viseme scale factors v2 (11 bytes, hundredths) ----------------------------------------------

export const SCALE_RESET = Uint8Array.of(0xff);

export function encodeVisemeScales(values: readonly number[]): Uint8Array<ArrayBuffer> {
  if (values.length !== 5 || !values.every(v => Number.isInteger(v) && v >= 0 && v <= 500)) throw new Error('Invalid mouth shape sensitivity settings.');
  const view = new DataView(new ArrayBuffer(11));
  view.setUint8(0, 2);
  values.forEach((v, i) => view.setUint16(1 + i * 2, v, true));
  return new Uint8Array(view.buffer);
}

export function decodeVisemeScales(view: DataView): number[] {
  if (view.byteLength === 5) throw new Error('Update your controller for two-decimal mouth shape sensitivity.');
  if (view.byteLength === 11 && view.getUint8(0) === 2) {
    const scales = Array.from({ length: 5 }, (_, i) => view.getUint16(1 + i * 2, true));
    if (scales.every(value => value <= 500)) return scales;
  }
  throw new Error('Invalid mouth shape sensitivity settings.');
}

/** Panel multiplier (0–5, two decimals) ↔ firmware hundredths. */
export const scaleToWire = (multiplier: number) => Math.round(Math.max(0, Math.min(5, multiplier)) * 100);
export const scaleFromWire = (hundredths: number) => hundredths / 100;

/** Viseme scores: 5 bytes AH/EE/OH/OO/TH 0–255, or null when malformed. */
export function decodeVisemeScores(view: DataView): number[] | null {
  return view.byteLength === 5 ? Array.from({ length: 5 }, (_, i) => view.getUint8(i)) : null;
}

// ---- Orientation v2 (10 bytes) -------------------------------------------------------------------

export interface OrientationSample {
  /** 0 unsupported (V2 hardware), 1 unavailable, 2 ready. */
  status: 0 | 1 | 2;
  pitch: number;
  roll: number;
}

export function decodeOrientation(view: DataView): OrientationSample {
  if (view.byteLength !== 10 || view.getUint8(0) !== 2 || view.getUint8(1) > 2) throw new Error('Invalid orientation packet');
  const sample = { status: view.getUint8(1) as 0 | 1 | 2, pitch: view.getFloat32(2, true), roll: view.getFloat32(6, true) };
  if (sample.status === 2 && ![sample.pitch, sample.roll].every(Number.isFinite)) throw new Error('Invalid orientation angles');
  return sample;
}

// ---- Hardware model ------------------------------------------------------------------------------

/** V4 boards have the fan characteristic; V2 boards do not (BLE_INTERFACE.md › Hardware Versions). */
export const modelName = (hasFan: boolean) => (hasFan ? 'KMMX V4' : 'KMMX V2');

/** Hex dump for the debug log: "02 00 00 50 41". */
export function hex(data: DataView | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(' ');
}
