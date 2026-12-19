export interface BoopSettings {
  empty: number;
  touch: number;
  release: number;
  activation: number;
  full: number;
}

export function validBoop(b: BoopSettings) {
  return Object.values(b).every(Number.isInteger) && b.empty <= 249 && b.touch >= 0 && b.touch + 5 <= b.empty &&
    b.release >= 0 && b.release < b.activation && b.activation < b.full && b.full <= 1022;
}

export type BoopCommand = 'empty' | 'touch' | 'save' | 'reset' | BoopSettings;

export function encodeBoop(command: BoopCommand) {
  if (typeof command === 'string') return Uint8Array.of(1, { empty: 1, touch: 2, save: 3, reset: 4 }[command]);
  if (!validBoop(command)) throw new Error('Invalid boop settings');
  const bytes = Uint8Array.of(1, 5, command.empty, command.touch, 0, 0, 0, 0, 0, 0);
  const v = new DataView(bytes.buffer);
  v.setUint16(4, command.release, true);
  v.setUint16(6, command.activation, true);
  v.setUint16(8, command.full, true);
  return bytes;
}

function reading(v: DataView) {
  return { status: v.getUint8(1), mm: v.getUint8(2), error: v.getUint8(3), proximity: v.getUint16(4, true) };
}

export type BoopTelemetry = ReturnType<typeof reading>;
export type SubscribeBoop = (receive: (sample: BoopTelemetry | undefined) => void) => () => void;

export function decodeBoopTelemetry(v: DataView): BoopTelemetry {
  if (v.byteLength !== 6 || v.getUint8(0) !== 1) throw new Error('Unsupported boop telemetry');
  return reading(v);
}

export function decodeBoop(v: DataView) {
  if (v.byteLength !== 20 || v.getUint8(0) !== 1) throw new Error('Unsupported boop record');
  const settings = {
    empty: v.getUint8(6), touch: v.getUint8(7), release: v.getUint16(8, true),
    activation: v.getUint16(10, true), full: v.getUint16(12, true),
  };
  return {
    settings, ...reading(v),
    result: v.getUint8(14), calibrated: !!v.getUint8(15), age: v.getUint16(16, true),
    dirty: !!v.getUint8(18), median: v.getUint8(19),
  };
}

export type BoopAccess = (command?: BoopCommand) => Promise<ReturnType<typeof decodeBoop> | undefined>;
