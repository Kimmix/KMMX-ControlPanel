import { EXPRESSION_DEFAULTS, EYES, MOUTHS, ORIENTATION_SAMPLE, SETTINGS_DEFAULTS, type FlatSettings } from '../state/defaults';
import { type LocalSensor, type MicSource, type MotionSource, startMic, startMotion } from './localSensors';
import type { CharacteristicName } from './protocol';
import { type RawSource, type RawValue } from './raw';
import { planWrites, type Known } from './settingsCodec';
import type { Capabilities, Device, DeviceEvent, DeviceListener, DeviceWrite, PairingPercent, StreamMode, TelemetryStream } from './types';

// A simulated KMMX V4 with the mockup's timings (docs/REFERENCE.md › Transitions and timers).
// It owns the pairing timers, the simulated telemetry, the capability flags and the write results.

export const SIMULATED_DEVICE_NAME = 'KMMX V4';
/** A made-up Web Bluetooth id; the live app shows device.id. */
export const SIMULATED_DEVICE_ID = 'kQ3x9FpZ7LmA2bWc1dE4gH==';
export const SIMULATED_FIRMWARE_COMMIT = 'a1b2c3d4e5f6-dirty';
/** Characteristics read during pairing: the readable ones the simulator has bytes for (Bluetooth details). */
export const CHARACTERISTIC_COUNT = 15;
/** The display refresh rate the simulated FPS aims for. */
export const FPS_TARGET = 60;
/** A write keeps the device busy this long, then reports its result. */
export const WRITE_MS = 450;
/** Reading every setting after the link is up. */
export const SETTINGS_READ_MS = 700;
/** Reconnecting to a paired device. */
export const CONNECT_MS = 600;
/** A restart keeps the controller away this long before it reconnects. */
export const RESTART_MS = 900;
export const FPS_SAMPLE_MS = 250;
export const LIP_METER_MS = 140;
export const MIC_SAMPLE_MS = 80;
export const MIC_SAMPLE_COUNT = 64;
/** How often the local motion sensor's angles are sent while it stands in for the suit's. */
export const MOTION_SAMPLE_MS = 50;

type PairingRunStep = readonly [delay: number, percent: PairingPercent | 'log', message: string];

/** Pairing run: each delay counts from the previous step, as in the mockup. */
export const PAIRING_RUN: readonly PairingRunStep[] = [
  [0, 30, 'Searching...'],
  [1500, 'log', 'device: ' + SIMULATED_DEVICE_NAME],
  [200, 50, 'Connecting...'],
  [900, 65, 'Loading...'],
  [700, 75, 'Syncing...'],
  [500, 'log', 'read  ' + CHARACTERISTIC_COUNT + ' characteristics'],
  [200, 90, 'Reading...'],
  [700, 100, 'Connected!'],
];

/** Simulated speech for the Lip sync page (docs/REFERENCE.md › Lip sync): sample i is level(i · 0.08). */
export function speechLevel(t: number): number {
  return Math.round(230 + 130 * Math.sin(7 * t) ** 2 + 8100 * Math.max(0, Math.sin(t * 2.4)) ** 2 * (.25 + .75 * Math.cos(10 * t) ** 2));
}

/** The 64 samples the Lip sync page opens with; the last one is pinned at 1840. */
export function initialMicSamples(): number[] {
  const samples = Array.from({ length: MIC_SAMPLE_COUNT }, (_, i) => speechLevel(i * .08));
  samples[MIC_SAMPLE_COUNT - 1] = 1840;
  return samples;
}

export interface SimulatorOptions {
  /** Randomness for telemetry; tests pass a fixed sequence. */
  random?: () => number;
  capabilities?: Partial<Capabilities>;
  /** This device's own sensors (Simulate › motion sensor / microphone); tests pass fakes. */
  sensors?: { motion: () => Promise<MotionSource>; mic: () => Promise<MicSource> };
}

export interface SimulatedDevice extends Device {
  /** The sample run the Lip sync page starts with. */
  readonly micSamples: readonly number[];
}

/** Orientation v2 packet: version 2, status ready, pitch and roll as little-endian float32. */
function orientationBytes(pitch: number, roll: number): Uint8Array {
  const view = new DataView(new ArrayBuffer(10));
  view.setUint8(0, 2);
  view.setUint8(1, 2);
  view.setFloat32(2, pitch, true);
  view.setFloat32(6, roll, true);
  return new Uint8Array(view.buffer);
}

/** An angle difference folded back into −180…180°. */
const wrap = (angle: number) => ((angle + 540) % 360) - 180;

const FLAT_DEFAULTS: FlatSettings = { ...SETTINGS_DEFAULTS.display, ...SETTINGS_DEFAULTS.lip, ...SETTINGS_DEFAULTS.motion, ...SETTINGS_DEFAULTS.cooling };

export function createSimulator({ random = Math.random, capabilities: initial, sensors = { motion: startMotion, mic: startMic } }: SimulatorOptions = {}): SimulatedDevice {
  const listeners = new Set<DeviceListener>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const streams = new Map<TelemetryStream, { mode: StreamMode; timer?: ReturnType<typeof setInterval>; read: boolean }>();
  let fpsTimer: ReturnType<typeof setInterval> | undefined;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  const pendingChanges: DeviceWrite[] = [];
  let pairing = false;
  let linked = false;
  let failNext = false;
  let micIndex = MIC_SAMPLE_COUNT;
  const capabilities: Capabilities = { fan: true, faceSize: true, ...initial };
  // This device's own sensors, when the demo uses them; `pending` names a start still waiting on a prompt (0: none).
  let motion: MotionSource | undefined;
  let mic: MicSource | undefined;
  const pending: Record<LocalSensor, number> = { motion: 0, mic: 0 };
  let sensorRuns = 0;
  /** Use the motion sensor when there is one (until Simulate turns it off). */
  let autoMotion = true;
  /** The motion sensor's angles at the last recenter (or when it was turned on). */
  let level = { pitch: 0, roll: 0 };
  let motionTimer: ReturnType<typeof setInterval> | undefined;

  // The simulated suit's characteristic bytes, encoded as the real adapter would write them, so
  // Bluetooth details decodes the same layouts in demo mode. It starts from the panel defaults and
  // follows every accepted write.
  const raw = new Map<CharacteristicName, RawValue>();
  let known: Known = { eyeState: EYES.indexOf(EXPRESSION_DEFAULTS.eyes), mouthState: MOUTHS.indexOf(EXPRESSION_DEFAULTS.mouth) };
  let slots = false;
  let pose = orientationBytes(ORIENTATION_SAMPLE.pitch, ORIENTATION_SAMPLE.roll);
  const keep = (name: CharacteristicName, bytes: Uint8Array, source: RawSource) => {
    if ((name === 'fanSpeed' && !capabilities.fan) || (name === 'faceSizes' && !capabilities.faceSize)) return;
    raw.set(name, { bytes: bytes.slice(), source });
  };
  /** Every readable value, as a settings read after connecting returns them. */
  function readAll() {
    const fps = raw.get('displayFps');
    raw.clear();
    const settings = { ...FLAT_DEFAULTS, ...known };
    const ops = [...planWrites({ setting: 'config', changes: settings }, settings), ...planWrites({ setting: 'eyeState', value: known.eyeState ?? 0 }, known)];
    for (const op of ops) keep(op.name, op.bytes, 'read');
    keep('slotMachineEnable', Uint8Array.of(+slots), 'read');
    keep('firmwareCommit', new TextEncoder().encode(SIMULATED_FIRMWARE_COMMIT), 'read');
    keep('orientation', pose, 'notify');
    if (fps) raw.set('displayFps', fps);
  }
  /** The bytes an accepted write leaves on the suit. */
  function applyWrite(change: DeviceWrite) {
    if (change.setting === 'config') known = { ...known, ...change.changes as Known };
    if (change.setting === 'lipSync') known = { ...known, lipEnabled: change.value };
    const ops = planWrites(change, known);
    if (change.setting === 'eyeState' || change.setting === 'mouthState') known = { ...known, [change.setting]: change.value };
    if (change.setting === 'slots') slots = change.value;
    for (const op of ops) if (op.name !== 'glitchTrigger' && op.name !== 'slotMachineSpin' && op.name !== 'orientationRecenter') keep(op.name, op.bytes, 'write');
  }

  // FPS shape: 60 fps target, a rare dip to 36–48 fps for 6–19 samples, smoothed.
  const fpsTarget = FPS_TARGET;
  let fpsLast = fpsTarget;
  let fpsDip = 0;

  const emit = (event: DeviceEvent) => { for (const listener of [...listeners]) listener(event); };
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
    timers.add(timer);
  };
  const clearLater = () => { for (const timer of timers) clearTimeout(timer); timers.clear(); };

  function sampleFps() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!fpsDip && random() < .005) fpsDip = 6 + Math.floor(random() * 14);
    const goal = fpsDip ? 36 + random() * 12 : fpsTarget - Math.abs(random() * 2.4 - .4);
    if (fpsDip) fpsDip--;
    fpsLast = Math.round(fpsLast + (goal - fpsLast) * .6);
    keep('displayFps', Uint8Array.of(fpsLast, fpsTarget), 'notify');
    emit({ type: 'fps', value: fpsLast });
  }

  // Random levels stand in for the microphone, as in the mockup's tickMeter(); the local microphone's
  // RMS when the demo uses it (speech reaches about 8000).
  function sampleLipMeter() {
    const level = mic ? Math.min(100, Math.round(mic.read() / 80)) : Math.round(20 + random() * 60);
    const columns = Array.from({ length: 7 }, (_, i) =>
      Math.max(1, Math.min(9, Math.round(level / 100 * 9 * (1 - Math.abs(i - 3) / 5) + random() * 2.5))));
    emit({ type: 'lip-meter', level, columns });
  }
  const sampleMic = () => emit({ type: 'mic-sample', level: mic ? mic.read() : speechLevel(micIndex++ * .08) });

  function sampleMotion() {
    const angles = motion?.read();
    if (!angles) return;
    const sample = { pitch: angles.pitch - level.pitch, roll: wrap(angles.roll - level.roll) };
    pose = orientationBytes(sample.pitch, sample.roll);
    keep('orientation', pose, 'notify');
    emit({ type: 'orientation', sample });
  }
  const startMotionTimer = () => {
    clearInterval(motionTimer);
    motionTimer = motion && linked ? setInterval(sampleMotion, MOTION_SAMPLE_MS) : undefined;
  };
  const sensorState = () => ({ motion: !!motion, mic: !!mic });
  function stopSensor(kind: LocalSensor) {
    if (kind === 'motion') { motion?.stop(); motion = undefined; startMotionTimer(); }
    else { mic?.stop(); mic = undefined; }
  }
  const SAMPLERS: Record<TelemetryStream, [ms: number, sample: () => void]> = {
    'lip-meter': [LIP_METER_MS, sampleLipMeter],
    'mic-sample': [MIC_SAMPLE_MS, sampleMic],
  };

  function setStream(kind: TelemetryStream, mode: StreamMode) {
    const current = streams.get(kind) ?? { mode: 'off', read: false };
    if (current.mode === mode) return;
    clearInterval(current.timer);
    const [ms, sample] = SAMPLERS[kind];
    const next: { mode: StreamMode; timer?: ReturnType<typeof setInterval>; read: boolean } = { mode, read: mode !== 'off' && current.read };
    // The lip meter shows a reading as soon as it is on (the mockup's syncSettings tick); the sample run
    // only moves while it plays.
    if (mode !== 'off' && kind === 'lip-meter' && !next.read) { sample(); next.read = true; }
    if (mode === 'live') next.timer = setInterval(sample, ms);
    streams.set(kind, next);
  }
  const stopStreams = () => { for (const kind of streams.keys()) setStream(kind, 'off'); };

  /** Starts one of this device's sensors; `quiet` (the automatic motion sensor) says nothing when there is none. */
  function startSensor(kind: LocalSensor, quiet: boolean) {
    if ((kind === 'motion' ? motion : mic) || pending[kind]) return;
    const run = pending[kind] = ++sensorRuns;
    sensors[kind]().then(source => {
      // Turned off (or disposed) while the prompt was open.
      if (run !== pending[kind]) return source.stop();
      pending[kind] = 0;
      if (kind === 'mic') mic = source as MicSource;
      else {
        motion = source as MotionSource;
        level = { ...motion.read() ?? { pitch: 0, roll: 0 } };
        startMotionTimer();
      }
      emit({ type: 'local-sensors', sensors: sensorState() });
    }, (error: unknown) => {
      if (run !== pending[kind]) return;
      pending[kind] = 0;
      if (quiet) return;
      emit({ type: 'notice', message: error instanceof Error ? error.message : String(error) });
      emit({ type: 'local-sensors', sensors: sensorState() });
    });
  }
  /**
   * The motion sensor is on whenever this device has one, until it is turned off in Simulate. Tried from
   * pair() and connect(), which run inside the tap that asked, so iOS can show its permission prompt.
   */
  const autoStartMotion = () => { if (autoMotion) startSensor('motion', true); };

  function connect() {
    pairing = false;
    linked = true;
    readAll();
    emit({ type: 'connected' });
    later(SETTINGS_READ_MS, () => emit({ type: 'settings-read' }));
    clearInterval(fpsTimer);
    fpsTimer = setInterval(sampleFps, FPS_SAMPLE_MS);
    startMotionTimer();
  }
  function unlink(reason: 'disconnect' | 'restart' | 'lost') {
    linked = false;
    clearLater();
    clearInterval(fpsTimer);
    startMotionTimer();
    stopStreams();
    raw.clear();
    emit({ type: 'disconnected', reason });
  }

  return {
    demo: true,
    name: SIMULATED_DEVICE_NAME,
    id: SIMULATED_DEVICE_ID,
    firmwareCommit: SIMULATED_FIRMWARE_COMMIT,
    get capabilities() { return { ...capabilities }; },
    get raw() { return new Map(raw); },
    micSamples: initialMicSamples(),
    pair() {
      if (pairing || linked) return;
      pairing = true;
      autoStartMotion();
      let at = 0;
      for (const [delay, step, message] of PAIRING_RUN) {
        at += delay;
        const time = at;
        later(time, () => {
          if (step === 'log') return emit({ type: 'pairing-log', message, at: time });
          emit({ type: 'pairing-step', percent: step, message, at: time });
          if (step === 100) connect();
        });
      }
    },
    connect() {
      if (linked) return;
      autoStartMotion();
      clearLater();
      emit({ type: 'connecting' });
      later(CONNECT_MS, connect);
    },
    disconnect() {
      if (linked) unlink('disconnect');
    },
    restart() {
      unlink('restart');
      later(RESTART_MS, () => {
        emit({ type: 'connecting' });
        later(CONNECT_MS, connect);
      });
    },
    write(change) {
      // Recenter: the next reading is level, as the firmware's next sample is.
      if (change.setting === 'recenter') later(WRITE_MS, () => {
        level = { ...motion?.read() ?? level };
        pose = orientationBytes(0, 0);
        keep('orientation', pose, 'notify');
        emit({ type: 'orientation', sample: { pitch: 0, roll: 0 } });
      });
      // A newer write replaces the pending one; only its result is reported (and decides every queued change).
      pendingChanges.push(change);
      clearTimeout(writeTimer);
      writeTimer = setTimeout(() => {
        writeTimer = undefined;
        const ok = !failNext;
        failNext = false;
        const changes = pendingChanges.splice(0);
        if (ok && linked) changes.forEach(applyWrite);
        emit({ type: 'write-result', ok });
      }, WRITE_MS);
    },
    refresh() { if (linked) readAll(); },
    stream(kind, mode) {
      // Readings only exist while the link is up.
      setStream(kind, linked ? mode : 'off');
    },
    failNextWrite(on) { failNext = on; },
    loseConnection() {
      if (linked) unlink('lost');
    },
    setCapability(name, on) {
      if (capabilities[name] === on) return;
      capabilities[name] = on;
      if (!on) raw.delete(name === 'fan' ? 'fanSpeed' : 'faceSizes');
      else if (linked) readAll();
      emit({ type: 'capabilities', capabilities: { ...capabilities } });
    },
    useLocalSensor(kind, on) {
      if (kind === 'motion') autoMotion = on;
      if (on) return startSensor(kind, false);
      pending[kind] = 0;
      stopSensor(kind);
      emit({ type: 'local-sensors', sensors: sensorState() });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      clearLater();
      clearTimeout(writeTimer);
      clearInterval(fpsTimer);
      pending.motion = pending.mic = 0;
      stopSensor('motion');
      stopSensor('mic');
      stopStreams();
      listeners.clear();
    },
  };
}
