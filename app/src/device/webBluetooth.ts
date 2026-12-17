// The slice of the Web Bluetooth API the adapter uses (https://webbluetoothcg.github.io/web-bluetooth/).
// Declared here instead of adding @types/web-bluetooth; tests implement the same shapes with fakes.

export interface BtCharacteristic extends EventTarget {
  readonly uuid: string;
  readonly value?: DataView | null;
  readValue(): Promise<DataView>;
  writeValue(value: BufferSource): Promise<void>;
  startNotifications(): Promise<BtCharacteristic>;
  stopNotifications?(): Promise<BtCharacteristic>;
}

export interface BtService {
  getCharacteristic(uuid: string): Promise<BtCharacteristic>;
}

export interface BtServer {
  readonly connected: boolean;
  connect(): Promise<BtServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BtService>;
}

export interface BtDevice extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: BtServer;
}

export interface BtRequestOptions {
  filters: { services?: string[]; name?: string }[];
  optionalServices?: string[];
}

export interface BtBluetooth {
  requestDevice(options: BtRequestOptions): Promise<BtDevice>;
  /** Devices this origin may use without a chooser (Chrome; may be missing). */
  getDevices?(): Promise<BtDevice[]>;
}

/** navigator.bluetooth, or undefined where the browser lacks Web Bluetooth. */
export function browserBluetooth(): BtBluetooth | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { bluetooth?: BtBluetooth }).bluetooth;
}
