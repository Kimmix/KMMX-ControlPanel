// Test-only fake of navigator.bluetooth with one KMMX controller: a GATT server whose characteristics
// record writes, answer reads and fire notifications. Used by Vitest (src/device/bluetooth.test.ts) and
// injected into pages by Playwright (tests/hardware.spec.ts). It never ships: nothing in src/ imports it.
//
// The function is self-contained (no imports, no classes) because Playwright passes its source text to
// the page. UUIDs come in as an argument (src/device/protocol.ts UUIDS).

import type { BtBluetooth, BtCharacteristic, BtDevice } from '../../src/device/webBluetooth';

export interface FakeBluetoothOptions {
  /** V2 board: no fan, no face sizes, orientation reports unsupported. */
  boop?: boolean;
  boopTelemetry?: boolean;
  v2?: boolean;
  name?: string;
  id?: string;
  /** The origin already has permission for the device (getDevices returns it). */
  permitted?: boolean;
  /** requestDevice rejects as if the chooser was cancelled. */
  cancelChooser?: boolean;
  /** Firmware before 3.0: no grouped records (Display effect, Lighting, Face state), so this panel cannot pair. */
  noRecords?: boolean;
}

export interface FakeBluetoothState {
  /** [characteristic name, hex bytes] for every write, in order. */
  writes: [string, string][];
  reads: string[];
  calls: string[];
  /** Writes currently running (the adapter must keep this at most 1). */
  inFlight: number;
  maxInFlight: number;
  /** Make the next write to this characteristic reject. */
  failNextWrite: string | null;
  /** Accept the next write to this characteristic at the transport level but keep the old value (firmware rejection). */
  ignoreNextWrite: string | null;
  /** Hold every write until release() is called. */
  holdWrites: boolean;
  release(): void;
  connected(): boolean;
  /** Set a characteristic's value and send a notification. */
  notify(name: string, bytes: number[]): void;
  /** Set a value without notifying (what the next read returns). */
  set(name: string, bytes: number[]): void;
  get(name: string): number[];
  /** The link drops (suit out of range). */
  drop(): void;
  /** gatt.connect() fails while true. */
  unreachable: boolean;
  listenerCount(name: string): number;
}

type Hooks = { characteristicvaluechanged: Set<EventListener> };

export function createFakeBluetooth(uuids: Record<string, string>, options: FakeBluetoothOptions = {}) {
  const f32 = (value: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, value, true); return [0, 1, 2, 3].map(i => b.getUint8(i)); };
  const u16 = (value: number) => [value & 255, value >> 8];
  const status = (rms: number, gate: number, shape: number, opening: number, mic = 0) =>
    [3, ...u16(1), ...u16(1), ...f32(rms), gate, shape, opening, 0, 0, mic, 0];
  const v2 = !!options.v2;
  // Values differ from the mockup defaults, so a test can see that reads replace them.
  const values: Record<string, number[]> = {
    // Face state: eye 2, mouth 3. Lighting: display 60, horn 40, cheek 50, #315BDC, #69EDFF.
    // Display effect: Gradient, #C0F4FF, #4276FF, thickness and speed 128, normal.
    ...(options.boop ? { boopCalibration: [1, 1, 152, 0, 0, 0, 200, 50, 80, 0, 150, 0, 132, 3, 0, 0, 10, 0, 0, 0] } : {}),
    ...(options.boopTelemetry ? { boopTelemetry: [1, 1, 152, 0, 0, 0] } : {}),
    faceState: [1, 2, 3], viseme: [1], lighting: [1, 60, 40, 50, 0x31, 0x5b, 0xdc, 0x69, 0xed, 0xff], reboot: [0],
    firmwareCommit: [...new TextEncoder().encode('0123456789ab')], slotMachineEnable: [0], slotMachineSpin: [0], orientationRecenter: [0],
    displayEffect: [1, 0, 0xc0, 0xf4, 0xff, 0x42, 0x76, 0xff, 128, 128, 0], glitchTrigger: [0], motionEnableFlags: [0x0f], tapSensitivity: [30], glitchIntensity: [60],
    visemeSettings: [2, ...f32(900), ...f32(1.5), 2], visemeScales: [2, ...u16(350), ...u16(130), ...u16(150), ...u16(110), ...u16(100)],
    visemeScores: [0, 0, 0, 0, 0], visemeStatus: status(120, 0, 0, 0),
    orientation: v2 ? [2, 0, 0, 0, 0, 0, 0, 0, 0, 0] : [2, 2, ...f32(12.34), ...f32(-8.06)], displayFps: [58, 60],
  };
  if (!v2) { values.fanSpeed = [70]; values.faceSizes = [110, 100, 90]; }
  // Grouped records (BLE_INTERFACE.md › Grouped records): a write is checked whole; a rejected one is accepted by
  // the transport and changes nothing, as the firmware does.
  const validRecord: Record<string, (b: number[]) => boolean> = {
    displayEffect: b => b.length === 11 && b[0] === 1 && b[1]! <= 5 && b[10]! <= 1,
    lighting: b => b.length === 10 && b[0] === 1 && b[1]! <= 100 && b[2]! <= 100 && b[3]! <= 100,
    faceState: b => b.length === 3 && b[0] === 1 && b[1]! < 14 && b[2]! < 10,
  };
  if (options.noRecords) for (const name of Object.keys(validRecord)) delete values[name];
  const nameOf: Record<string, string> = {};
  for (const [name, uuid] of Object.entries(uuids)) nameOf[uuid] = name;

  const hooks: Record<string, Hooks> = {};
  let linked = false;
  let pendingRelease: (() => void)[] = [];
  const view = (bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
  const hexOf = (data: BufferSource) => {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(' ');
  };
  const bytesOf = (data: BufferSource) => [...(data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength))];
  const lost = () => Object.assign(new Error('GATT Server is disconnected. Cannot perform GATT operations.'), { name: 'NetworkError' });

  const state: FakeBluetoothState = {
    writes: [], reads: [], calls: [], inFlight: 0, maxInFlight: 0, failNextWrite: null, ignoreNextWrite: null, holdWrites: false, unreachable: false,
    release() { const waiting = pendingRelease; pendingRelease = []; waiting.forEach(run => run()); },
    connected: () => linked,
    notify(name, bytes) {
      values[name] = bytes;
      const characteristic = characteristics[name];
      if (!characteristic || !linked) return;
      (characteristic as unknown as { value: DataView }).value = view(bytes);
      characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    },
    set(name, bytes) { values[name] = bytes; },
    get: name => values[name] ?? [],
    drop() {
      if (!linked) return;
      linked = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    listenerCount: name => hooks[name]?.characteristicvaluechanged.size ?? 0,
  };

  const characteristics: Record<string, EventTarget> = {};
  for (const name of Object.keys(values)) {
    const target = new EventTarget();
    const listeners: Hooks = { characteristicvaluechanged: new Set() };
    hooks[name] = listeners;
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    Object.assign(target, {
      uuid: uuids[name],
      value: null,
      addEventListener(type: string, listener: EventListener) { if (type === 'characteristicvaluechanged') listeners.characteristicvaluechanged.add(listener); add(type, listener); },
      removeEventListener(type: string, listener: EventListener) { if (type === 'characteristicvaluechanged') listeners.characteristicvaluechanged.delete(listener); remove(type, listener); },
      async readValue() {
        if (!linked) throw lost();
        state.reads.push(name);
        return view(values[name]!);
      },
      async writeValue(data: BufferSource) {
        if (!linked) throw lost();
        state.inFlight++;
        state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
        try {
          if (state.holdWrites) await new Promise<void>(resolve => pendingRelease.push(resolve));
          state.writes.push([name, hexOf(data)]);
          if (state.failNextWrite === name) { state.failNextWrite = null; throw Object.assign(new Error('GATT operation failed for unknown reason.'), { name: 'NotSupportedError' }); }
          const bytes = bytesOf(data);
          if (state.ignoreNextWrite === name) { state.ignoreNextWrite = null; return; }
          if (validRecord[name]) { if (validRecord[name](bytes)) values[name] = bytes; }
          else if (name === 'visemeScales' && bytes.length === 1 && bytes[0] === 0xff) values[name] = [2, ...u16(350), ...u16(130), ...u16(150), ...u16(110), ...u16(100)];
          else if (name === 'boopCalibration' && bytes[1] === 5) values[name] = [1, 1, 152, 0, 0, 0, ...bytes.slice(2), 0, 1, 10, 0, 1, 0];
          else if (name === 'reboot') setTimeout(() => state.drop(), 10);
          // Recenter: the suit's next orientation sample is level.
          else if (name === 'orientationRecenter') setTimeout(() => state.notify('orientation', [2, 2, 0, 0, 0, 0, 0, 0, 0, 0]), 0);
          else if (name !== 'glitchTrigger' && name !== 'slotMachineSpin') values[name] = bytes;
          if (name === 'visemeSettings') values.visemeStatus = [...values.visemeStatus!.slice(0, 15), 0];
        } finally {
          state.inFlight--;
        }
      },
      async startNotifications() { if (!linked) throw lost(); return target; },
      async stopNotifications() { return target; },
    });
    characteristics[name] = target;
  }

  const service = {
    async getCharacteristic(uuid: string) {
      if (!linked) throw lost();
      const characteristic = characteristics[nameOf[uuid] ?? ''];
      if (!characteristic) throw Object.assign(new Error('No Characteristics matching UUID ' + uuid + ' found in Service.'), { name: 'NotFoundError' });
      return characteristic as unknown as BtCharacteristic;
    },
  };
  const server = {
    get connected() { return linked; },
    async connect() {
      state.calls.push('gatt.connect');
      if (state.unreachable) throw Object.assign(new Error('Connection attempt failed.'), { name: 'NetworkError' });
      linked = true;
      return server;
    },
    disconnect() {
      state.calls.push('gatt.disconnect');
      if (!linked) return;
      linked = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    async getPrimaryService() { if (!linked) throw lost(); return service; },
  };
  const device: BtDevice = Object.assign(new EventTarget(), { id: options.id ?? 'fAkEiD0123456789abcdEF==', name: options.name ?? 'KMMX-Fursuit', gatt: server });
  let permitted = !!options.permitted;
  const bluetooth: BtBluetooth = {
    async requestDevice() {
      state.calls.push('requestDevice');
      if (options.cancelChooser) throw Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' });
      permitted = true;
      return device;
    },
    async getDevices() {
      state.calls.push('getDevices');
      return permitted ? [device] : [];
    },
  };
  return { bluetooth, state, device };
}
