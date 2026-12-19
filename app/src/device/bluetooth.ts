import { encodeBoop, decodeBoop, decodeBoopTelemetry, type BoopTelemetry } from './boop';
import { createDebugLog, type DebugLog } from './debug';
import {
  ADVERTISED_NAME, CHARACTERISTICS, decodeFirmwareCommit, decodeFps, decodeOrientation, decodeVisemeScales, decodeVisemeScores,
  decodeVisemeSettings, decodeVisemeStatus, HARDWARE_OPTIONAL, hex, modelName, RECORD_NAMES, REQUIRED, sameBytes, sameVisemeSettings,
  SERVICE_UUID, UUIDS, type CharacteristicName,
} from './protocol';
import { copyBytes, type RawSource, type RawValue } from './raw';
import { decodeRead, planWrites, READ_ORDER, type Known, type WriteOp } from './settingsCodec';
import type { Capabilities, Device, DeviceEvent, DeviceListener, DeviceWrite, MicStatus, StreamMode, TelemetryStream } from './types';
import type { BtBluetooth, BtCharacteristic, BtDevice, BtServer } from './webBluetooth';

// The Web Bluetooth adapter: a real KMMX controller behind the same Device interface as the simulator.
// Behaviour follows the working root controller (src/core/ble.js, src/managers/ble-manager.js,
// src/core/viseme.js, src/core/orientation.js): one GATT operation in flight with a 50 ms gap, required
// and optional characteristics, notification subscriptions, two link retries with backoff, and
// lip-sync tuning checked by reading it back.

/** Shown before a suit has been chosen. */
export const UNPAIRED_NAME = 'KMMX';
/** Gap after each GATT operation (src/managers/ble-manager.js processQueue). */
export const GATT_GAP_MS = 50;
/** Let a fresh link settle before the service lookup (src/core/ble.js connectToDevice). */
export const SETTLE_MS = 200;
/** Retries when the link drops while connecting, 500 ms then 1 s (src/core/ble.js MAX_RETRIES). */
export const LINK_RETRIES = 2;
/** Orientation readings older than this are cleared (BLE_INTERFACE.md › Live orientation). */
export const ORIENTATION_STALE_MS = 2000;
/** After a reboot command: wait, then try to reconnect this many times, this far apart. */
export const RESTART_WAIT_MS = 3000;
export const RESTART_ATTEMPTS = 6;
export const RESTART_RETRY_MS = 2500;

export interface BleDeviceOptions {
  bluetooth: BtBluetooth;
  log?: DebugLog;
  /** Clock for pairing log times; tests pass a fake. */
  now?: () => number;
}

class Disconnected extends Error {
  constructor() { super('Disconnected'); }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Chrome's messages are the only way to tell these apart (src/core/ble.js startBLE). */
export function describeError(error: unknown): string {
  const e = error as { name?: string; message?: string } | undefined;
  const message = e?.message || String(error);
  if (e?.name === 'NotFoundError' && /cancel/i.test(message)) return 'No suit chosen.';
  if (/adapter not available|low energy not available/i.test(message)) return 'Bluetooth is off. Turn it on and try again.';
  if (/blocked|denied|globally disabled/i.test(message)) return 'Bluetooth is blocked for this site.';
  if (/user gesture/i.test(message)) return 'Tap the button again to choose your suit.';
  return message;
}
const isLinkDrop = (error: unknown) => /^disconnected$|gatt server.*disconnect|device disconnected|network error/i.test((error as Error)?.message ?? '');

export function createBleDevice({ bluetooth, log = createDebugLog(), now = () => performance.now() }: BleDeviceOptions): Device {
  const listeners = new Set<DeviceListener>();
  const chars = new Map<CharacteristicName, BtCharacteristic>();
  const notifyHandlers = new Map<CharacteristicName, EventListener>();
  const streams: Record<TelemetryStream, StreamMode> = { 'lip-meter': 'off', 'mic-sample': 'off' };
  const stillSent: Record<TelemetryStream, boolean> = { 'lip-meter': false, 'mic-sample': false };
  const watched = new WeakSet<BtDevice>();
  /** Everything known about the suit's settings: the last read plus later writes (grouped records need it). */
  let known: Known = {};
  let target: BtDevice | null = null;
  let generation = 0;
  let linked = false;
  /** pair() or connect() is running. */
  let linking = false;
  /** The next drop is ours (disconnect(), restart()). */
  let expectDrop = false;
  /** A silent reconnect to a remembered device failed: the next Reconnect opens the chooser. */
  let skipKnown = false;
  let disposed = false;
  let chain: Promise<unknown> = Promise.resolve();
  let pendingWrites = 0;
  /** Writes waiting in the queue, by characteristic: a newer write replaces the bytes instead of queueing again. */
  const queuedOps = new Map<CharacteristicName, WriteOp>();
  let writeFailed = false;
  let orientationTimer: ReturnType<typeof setTimeout> | undefined;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let lastMic: MicStatus = 'ok';
  const lastNotifyLog = new Map<CharacteristicName, number>();
  /** The bytes each characteristic last carried on this link (Bluetooth details). */
  const raw = new Map<CharacteristicName, RawValue>();
  /** Keep bytes from `from`, unless the link it belongs to has since gone (teardown clears `chars`). */
  const keep = (name: CharacteristicName, from: BtCharacteristic, data: DataView | Uint8Array, source: RawSource) => {
    if (chars.get(name) === from) raw.set(name, { bytes: copyBytes(data), source });
  };
  const info = { name: UNPAIRED_NAME, id: '', firmwareCommit: '—' };
  const capabilities: Capabilities = { fan: true, faceSize: true };

  const emit = (event: DeviceEvent) => { if (!disposed) for (const listener of [...listeners]) listener(event); };

  /** One GATT operation at a time, as the root's BLECharacteristicManager. A disconnect cancels queued ones. */
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const gen = generation;
    const run = chain.then(async () => {
      if (gen !== generation) throw new Disconnected();
      try {
        const result = await operation();
        if (gen !== generation) throw new Disconnected();
        return result;
      } finally {
        await sleep(GATT_GAP_MS);
      }
    });
    chain = run.catch(() => {});
    return run;
  }

  const readChar = (name: CharacteristicName) => enqueue(async () => {
    const characteristic = chars.get(name);
    if (!characteristic) return undefined;
    const value = await characteristic.readValue();
    log('read', name, hex(value));
    keep(name, characteristic, value, 'read');
    return value;
  });

  function sendStream(kind: TelemetryStream, event: DeviceEvent) {
    const mode = streams[kind];
    if (mode === 'live' || (mode === 'still' && !stillSent[kind])) {
      stillSent[kind] = true;
      emit(event);
    }
  }

  function logNotify(name: CharacteristicName, value: DataView) {
    const t = now();
    if (t - (lastNotifyLog.get(name) ?? -Infinity) < 1000) return;
    lastNotifyLog.set(name, t);
    log('notify', name, hex(value), '(logged at most once a second)');
  }

  // ---- Notifications ------------------------------------------------------------------------------

  const boopListeners = new Set<(sample: BoopTelemetry | undefined) => void>();

  const NOTIFY: Partial<Record<CharacteristicName, (value: DataView) => void>> = {
    boopTelemetry: value => {
      const sample = decodeBoopTelemetry(value);
      for (const receive of boopListeners) receive(sample);
    },
    displayFps: value => emit({ type: 'fps', value: decodeFps(value).fps }),
    orientation: value => {
      clearTimeout(orientationTimer);
      let sample: { pitch: number; roll: number } | null = null;
      try {
        const decoded = decodeOrientation(value);
        if (decoded.status === 2) sample = { pitch: decoded.pitch, roll: decoded.roll };
      } catch { /* invalid packet: clear the reading */ }
      emit({ type: 'orientation', sample });
      if (sample) orientationTimer = setTimeout(() => emit({ type: 'orientation', sample: null }), ORIENTATION_STALE_MS);
    },
    visemeStatus: value => {
      const status = decodeVisemeStatus(value);
      const mic: MicStatus = status.mic === 2 ? 'init-error' : status.mic === 1 ? 'read-error' : 'ok';
      if (mic !== lastMic) { lastMic = mic; emit({ type: 'mic-status', status: mic }); }
      const level = Math.round(status.opening / 60 * 100);
      sendStream('lip-meter', { type: 'lip-meter', level, columns: meterColumns(level) });
      // One decimal, as 1.0 showed it: quiet rooms read around 10–20, where whole numbers step visibly.
      sendStream('mic-sample', { type: 'mic-sample', level: Math.min(10000, Math.round(status.rms * 10) / 10), shape: status.opening ? status.shape : null });
    },
    visemeScores: value => {
      const bytes = decodeVisemeScores(value);
      emit({ type: 'viseme-scores', scores: bytes && bytes.map(byte => Math.round(byte * 100 / 255)) });
    },
  };

  async function subscribe(name: CharacteristicName, gen: number) {
    const characteristic = chars.get(name);
    const handle = NOTIFY[name];
    if (!characteristic || !handle) return;
    const listener: EventListener = event => {
      if (gen !== generation) return;
      const value = (event.target as BtCharacteristic).value;
      if (!value) return;
      logNotify(name, value);
      keep(name, characteristic, value, 'notify');
      try { handle(value); } catch (error) { log('notify', name, 'ignored:', (error as Error).message); }
    };
    // Listen before starting notifications and reading, so no packet is missed (src/core/orientation.js).
    characteristic.addEventListener('characteristicvaluechanged', listener);
    notifyHandlers.set(name, listener);
    try {
      await enqueue(() => characteristic.startNotifications());
      log('notify', name, 'on');
      if (name === 'boopTelemetry') return; // Notify only.
      const first = await readChar(name);
      if (first && gen === generation) handle(first);
    } catch (error) {
      if (error instanceof Disconnected) throw error;
      log('notify', name, 'unavailable:', (error as Error).message);
      if (name === 'boopTelemetry' && notifyHandlers.get(name) === listener) {
        for (const receive of [...boopListeners]) receive(undefined);
      }
      if (name === 'visemeScores') emit({ type: 'viseme-scores', scores: null });
    }
  }

  // ---- Link ---------------------------------------------------------------------------------------

  /** Drop every per-link resource. The device object and its settings stay for a reconnect. */
  function teardown() {
    generation++;
    linked = false;
    for (const [name, listener] of notifyHandlers) chars.get(name)?.removeEventListener('characteristicvaluechanged', listener);
    notifyHandlers.clear();
    boopListeners.clear();
    chars.clear();
    raw.clear();
    clearTimeout(orientationTimer);
    pendingWrites = 0;
    queuedOps.clear();
    writeFailed = false;
    lastMic = 'ok';
    stillSent['lip-meter'] = stillSent['mic-sample'] = false;
  }

  function watch(device: BtDevice) {
    if (watched.has(device)) return;
    watched.add(device);
    device.addEventListener('gattserverdisconnected', onDrop);
  }

  function onDrop(event: Event) {
    if (event.target !== target || disposed) return;
    log('gattserverdisconnected', expectDrop ? '(expected)' : '(unexpected)');
    if (expectDrop) { expectDrop = false; return; }
    if (linking) return; // the connect in progress fails and reports it
    if (!linked) return;
    teardown();
    emit({ type: 'orientation', sample: null });
    emit({ type: 'disconnected', reason: 'lost' });
  }

  async function openServer(device: BtDevice): Promise<BtServer> {
    const gatt = device.gatt;
    if (!gatt) throw new Error('Device GATT not available');
    for (let attempt = 0; ; attempt++) {
      try {
        log('gatt.connect', attempt ? '(retry ' + attempt + ')' : '');
        const server = gatt.connected ? gatt : await gatt.connect();
        await sleep(SETTLE_MS);
        if (!server.connected) throw new Error('GATT Server disconnected after connection attempt');
        return server;
      } catch (error) {
        if (!isLinkDrop(error) || attempt >= LINK_RETRIES) throw error;
        await sleep(500 * 2 ** attempt);
      }
    }
  }

  /**
   * Connect, discover, subscribe and read everything. `step` reports pairing progress (pair() only).
   * Resolves once settings-read has been emitted.
   */
  async function link(device: BtDevice, step?: (percent: 50 | 65 | 75 | 90 | 100, message: string) => void, stepLog?: (message: string) => void) {
    teardown();
    target = device;
    watch(device);
    info.id = device.id;
    step?.(50, 'Connecting...');
    const server = await openServer(device);
    const gen = generation;
    step?.(65, 'Loading...');
    const service = await server.getPrimaryService(SERVICE_UUID);
    step?.(75, 'Syncing...');
    const missing: CharacteristicName[] = [];
    for (const name of CHARACTERISTICS) {
      try {
        chars.set(name, await service.getCharacteristic(UUIDS[name]));
      } catch (error) {
        // Firmware before 3.0 has no grouped records: say so plainly instead of naming a characteristic.
        if (RECORD_NAMES.includes(name)) throw new Error("Update the suit's firmware to 3.0 to use this panel.", { cause: error });
        if (REQUIRED.includes(name)) throw new Error('This suit lacks the ' + name + ' characteristic: ' + (error as Error).message, { cause: error });
        missing.push(name);
      }
    }
    log('characteristics found', chars.size, 'missing', missing.join(', ') || 'none');
    stepLog?.('read  ' + chars.size + ' characteristics');
    capabilities.fan = chars.has('fanSpeed');
    capabilities.faceSize = chars.has('faceSizes');
    info.name = modelName(capabilities.fan);
    for (const name of ['displayFps', 'orientation', 'visemeStatus', 'visemeScores'] as const) await subscribe(name, gen);
    step?.(90, 'Reading...');
    const commit = chars.has('firmwareCommit') ? await readChar('firmwareCommit').catch(() => undefined) : undefined;
    info.firmwareCommit = commit ? decodeFirmwareCommit(commit) : 'Unavailable';
    if (gen !== generation || !server.connected) throw new Error('Device disconnected while reading');
    step?.(100, 'Connected!');
    linked = true;
    emit({ type: 'info', ...info });
    emit({ type: 'capabilities', capabilities: { ...capabilities } });
    emit({ type: 'connected' });
    // V2 boards have neither fan nor face sizes (BLE_INTERFACE.md › V4 Only); only V4 firmware can be outdated there.
    const outdated = missing.filter(name => !HARDWARE_OPTIONAL.includes(name) && (capabilities.fan || name !== 'faceSizes'));
    if (outdated.length) {
      stepLog?.('firmware lacks ' + outdated.length + ' features, update it');
      emit({ type: 'notice', message: "Your suit's firmware is missing " + outdated.length + ' features. Update it to use them.' });
    }
    await readSettings();
  }

  async function readSettings() {
    const gen = generation;
    const values: Partial<Record<CharacteristicName, DataView>> = {};
    for (const name of READ_ORDER) {
      if (!chars.has(name)) continue;
      try {
        const value = await readChar(name);
        if (value) values[name] = value;
      } catch (error) {
        if (error instanceof Disconnected) return;
        log('read', name, 'failed:', (error as Error).message);
      }
    }
    if (gen !== generation) return;
    const result = decodeRead(values);
    known = { ...known, ...result.values };
    if (result.eyeState !== undefined) known.eyeState = result.eyeState;
    if (result.mouthState !== undefined) known.mouthState = result.mouthState;
    if (capabilities.faceSize !== result.faceSizes) {
      capabilities.faceSize = result.faceSizes;
      emit({ type: 'capabilities', capabilities: { ...capabilities } });
    }
    log('settings', JSON.stringify(result));
    emit({ type: 'settings-read', values: result.values, eyeState: result.eyeState, mouthState: result.mouthState, slots: result.slots });
  }

  /** A remembered device this origin may use without the chooser (src/core/ble.js reconnectBLE). */
  async function rememberedDevice(): Promise<BtDevice | null> {
    if (skipKnown) return null;
    if (target) return target;
    if (!bluetooth.getDevices) return null;
    const devices = await bluetooth.getDevices();
    log('getDevices', devices.map(d => d.name + ' ' + d.id).join(', ') || 'none');
    return devices.find(({ name }) => name === ADVERTISED_NAME) ?? (devices.length === 1 ? devices[0]! : null);
  }

  const choose = () => {
    log('requestDevice');
    return bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }] });
  };

  async function reconnect(): Promise<void> {
    const remembered = await rememberedDevice();
    const device = remembered ?? await choose();
    log('device', device.name, device.id, remembered ? '(remembered)' : '(chosen)');
    try {
      await link(device);
    } catch (error) {
      if (remembered) skipKnown = true;
      throw error;
    }
    skipKnown = false;
  }

  function finishWrite(ok: boolean) {
    if (!ok) writeFailed = true;
    if (--pendingWrites > 0) return;
    pendingWrites = 0;
    const result = !writeFailed;
    writeFailed = false;
    emit({ type: 'write-result', ok: result });
  }

  async function runOp(op: WriteOp) {
    const characteristic = chars.get(op.name);
    if (!characteristic) throw new Error(op.name + ' is not supported by this firmware');
    log('write', op.name, hex(op.bytes));
    await characteristic.writeValue(op.bytes);
    keep(op.name, characteristic, op.bytes, 'write');
    if (op.verify === 'visemeSettings') {
      const readback = await characteristic.readValue();
      keep(op.name, characteristic, readback, 'read');
      const actual = decodeVisemeSettings(readback);
      const status = chars.get('visemeStatus');
      const statusValue = status && await status.readValue();
      if (status && statusValue) keep('visemeStatus', status, statusValue, 'read');
      const result = statusValue ? decodeVisemeStatus(statusValue).result : 0;
      if (!sameVisemeSettings(actual, decodeVisemeSettings(view(op.bytes))) || result === 1) throw new Error('Settings were not applied.');
    } else if (op.verify === 'record') {
      // The firmware rejects a whole record when any field is out of range; only the readback tells.
      const readback = await characteristic.readValue();
      keep(op.name, characteristic, readback, 'read');
      if (!sameBytes(readback, op.bytes)) throw new Error(op.name + ' was not applied.');
    } else if (op.verify === 'visemeScales') {
      const readback = await characteristic.readValue();
      keep(op.name, characteristic, readback, 'read');
      const actual = decodeVisemeScales(readback);
      const expected = decodeVisemeScales(view(op.bytes));
      if (actual.some((value, i) => value !== expected[i])) throw new Error('Mouth shape sensitivity settings were not applied.');
    }
  }

  return {
    demo: false,
    get name() { return info.name; },
    get id() { return info.id; },
    get firmwareCommit() { return info.firmwareCommit; },
    get capabilities() { return { ...capabilities }; },
    get raw() { return new Map(raw); },

    pair() {
      if (linking || linked) return;
      linking = true;
      const start = now();
      const at = () => Math.round(now() - start);
      emit({ type: 'pairing-step', percent: 30, message: 'Searching...', at: 0 });
      // The chooser opens synchronously inside the Connect tap (a user gesture in the foreground page).
      const chosen = choose();
      void (async () => {
        try {
          const device = await chosen;
          emit({ type: 'pairing-log', message: 'device: ' + (device.name || 'unnamed'), at: at() });
          log('device', device.name, device.id, '(chosen)');
          await link(device,
            (percent, message) => emit({ type: 'pairing-step', percent, message, at: at() }),
            message => emit({ type: 'pairing-log', message, at: at() }));
        } catch (error) {
          log('pairing failed:', error);
          const wasLinked = linked;
          teardown();
          if (wasLinked) emit({ type: 'disconnected', reason: 'lost' });
          else {
            if (target?.gatt?.connected) { expectDrop = true; target.gatt.disconnect(); }
            emit({ type: 'pairing-failed', message: describeError(error), at: at() });
          }
        } finally {
          linking = false;
        }
      })();
    },

    connect() {
      if (linking || linked) return;
      linking = true;
      clearTimeout(restartTimer);
      emit({ type: 'connecting' });
      void reconnect().catch(error => {
        log('reconnect failed:', error);
        const wasLinked = linked;
        teardown();
        if (target?.gatt?.connected) { expectDrop = true; target.gatt.disconnect(); }
        emit(wasLinked ? { type: 'disconnected', reason: 'lost' } : { type: 'connect-failed', message: describeError(error) });
      }).finally(() => { linking = false; });
    },

    disconnect() {
      if (!linked) return;
      teardown();
      emit({ type: 'orientation', sample: null });
      emit({ type: 'disconnected', reason: 'disconnect' });
      if (target?.gatt?.connected) { expectDrop = true; target.gatt.disconnect(); }
    },

    restart() {
      if (!linked || linking) return;
      const reboot = chars.get('reboot');
      log('write reboot 01');
      // The suit drops the link as it reboots; the write may report that, which is expected.
      expectDrop = true;
      void reboot?.writeValue(Uint8Array.of(1)).catch(error => log('reboot write:', (error as Error).message));
      teardown();
      emit({ type: 'orientation', sample: null });
      emit({ type: 'disconnected', reason: 'restart' });
      let attempt = 0;
      const retry = () => {
        if (disposed || linked) return;
        if (attempt === 0) emit({ type: 'connecting' });
        linking = true;
        const device = target;
        if (!device) return;
        void link(device).then(() => { linking = false; }, error => {
          linking = false;
          teardown();
          log('reconnect after restart failed:', (error as Error).message);
          if (++attempt < RESTART_ATTEMPTS) restartTimer = setTimeout(retry, RESTART_RETRY_MS);
          else emit({ type: 'connect-failed', message: describeError(error) });
        });
      };
      restartTimer = setTimeout(() => { expectDrop = false; retry(); }, RESTART_WAIT_MS);
    },

    boopTelemetry(receive) {
      const name = 'boopTelemetry';
      const characteristic = chars.get(name);
      if (!characteristic) {
        receive(undefined);
        return () => {};
      }
      boopListeners.add(receive);
      if (!notifyHandlers.has(name)) {
        void subscribe(name, generation).catch(error => {
          if (!(error instanceof Disconnected)) log('notify', name, (error as Error).message);
        });
      }
      return () => {
        if (!boopListeners.delete(receive) || boopListeners.size) return;
        const listener = notifyHandlers.get(name);
        if (listener) characteristic.removeEventListener('characteristicvaluechanged', listener);
        notifyHandlers.delete(name);
        void enqueue(async () => { await characteristic.stopNotifications?.(); })
          .catch(error => log('notify', name, 'stop:', (error as Error).message));
      };
    },

    boopCalibration(command) {
      return enqueue(async () => {
        const characteristic = chars.get('boopCalibration');
        if (!characteristic) return undefined;
        if (command !== undefined) await characteristic.writeValue(encodeBoop(command));
        const value = await characteristic.readValue();
        keep('boopCalibration', characteristic, value, 'read');
        return decodeBoop(value);
      });
    },

    write(change: DeviceWrite) {
      if (!linked) return;
      if (change.setting === 'config') known = { ...known, ...change.changes as Known };
      if (change.setting === 'lipSync') known = { ...known, lipEnabled: change.value };
      let ops: WriteOp[];
      try {
        ops = planWrites(change, known);
        if (change.setting === 'eyeState' || change.setting === 'mouthState') known = { ...known, [change.setting]: change.value };
      } catch (error) {
        log('write rejected:', (error as Error).message);
        pendingWrites++;
        queueMicrotask(() => finishWrite(false));
        return;
      }
      pendingWrites++;
      if (!ops.length) { log('write', change.setting, '(no characteristic, preview only)'); queueMicrotask(() => finishWrite(true)); return; }
      const gen = generation;
      // A slider drag sends a stream of writes: one still waiting for the same characteristic just takes the newer bytes.
      const fresh = ops.filter(op => { const waiting = queuedOps.has(op.name); queuedOps.set(op.name, op); return !waiting; });
      if (!fresh.length) {
        log('write', change.setting, '(merged into the queued write)');
        void chain.then(() => { if (gen === generation) finishWrite(true); });
        return;
      }
      void enqueue(async () => {
        for (const op of fresh) {
          const latest = queuedOps.get(op.name) ?? op;
          queuedOps.delete(op.name);
          await runOp(latest);
        }
      }).then(
        () => { if (gen === generation) finishWrite(true); },
        error => {
          if (error instanceof Disconnected || gen !== generation) return;
          log('write failed:', (error as Error).message);
          finishWrite(false);
        });
    },

    refresh() {
      if (!linked) return;
      void (async () => {
        const commit = chars.has('firmwareCommit') ? await readChar('firmwareCommit').catch(() => undefined) : undefined;
        if (commit) { info.firmwareCommit = decodeFirmwareCommit(commit); emit({ type: 'info', ...info }); }
        await readSettings();
      })().catch(error => log('refresh failed:', (error as Error).message));
    },

    stream(kind, mode) {
      if (streams[kind] === mode) return;
      streams[kind] = mode;
      stillSent[kind] = false;
    },

    // Demo controls belong to the simulator; the panel hides them for a real suit.
    failNextWrite() {},
    loseConnection() {},
    setCapability() {},
    useLocalSensor() {},

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    dispose() {
      clearTimeout(restartTimer);
      const device = target;
      teardown();
      if (device) device.removeEventListener('gattserverdisconnected', onDrop);
      if (device?.gatt?.connected) { expectDrop = true; device.gatt.disconnect(); }
      disposed = true;
      listeners.clear();
    },
  };
}

/** Seven dot-column heights (1–9) for the Lip sync tile, highest in the middle, like the simulator's shape. */
export function meterColumns(level: number): number[] {
  return Array.from({ length: 7 }, (_, i) => Math.max(1, Math.min(9, Math.round(level / 100 * 9 * (1 - Math.abs(i - 3) / 5)))));
}
