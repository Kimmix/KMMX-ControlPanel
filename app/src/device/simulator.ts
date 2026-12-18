import type { Capabilities, Device, DeviceEvent, DeviceListener, PairingPercent, StreamMode, TelemetryStream } from './types';

// A simulated KMMX V4 with the mockup's timings (docs/REFERENCE.md › Transitions and timers).
// It owns the pairing timers, the simulated telemetry, the capability flags and the write results.

export const SIMULATED_DEVICE_NAME = 'KMMX V4';
/** A made-up Web Bluetooth id; the live app shows device.id. */
export const SIMULATED_DEVICE_ID = 'kQ3x9FpZ7LmA2bWc1dE4gH==';
export const SIMULATED_FIRMWARE_COMMIT = 'a1b2c3d4e5f6-dirty';
/** Characteristics read during pairing (the mockup's Bluetooth details list). */
export const CHARACTERISTIC_COUNT = 25;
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
}

export interface SimulatedDevice extends Device {
  /** The sample run the Lip sync page starts with. */
  readonly micSamples: readonly number[];
}

export function createSimulator({ random = Math.random, capabilities: initial }: SimulatorOptions = {}): SimulatedDevice {
  const listeners = new Set<DeviceListener>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const streams = new Map<TelemetryStream, { mode: StreamMode; timer?: ReturnType<typeof setInterval>; read: boolean }>();
  let fpsTimer: ReturnType<typeof setInterval> | undefined;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let pairing = false;
  let linked = false;
  let failNext = false;
  let micIndex = MIC_SAMPLE_COUNT;
  const capabilities: Capabilities = { fan: true, faceSize: true, ...initial };

  // FPS shape: 60 fps target, a rare dip to 36–48 fps for 6–19 samples, smoothed.
  const fpsTarget = 60;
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
    emit({ type: 'fps', value: fpsLast });
  }

  // Random levels stand in for the microphone, as in the mockup's tickMeter().
  function sampleLipMeter() {
    const level = Math.round(20 + random() * 60);
    const columns = Array.from({ length: 7 }, (_, i) =>
      Math.max(1, Math.min(9, Math.round(level / 100 * 9 * (1 - Math.abs(i - 3) / 5) + random() * 2.5))));
    emit({ type: 'lip-meter', level, columns });
  }
  const sampleMic = () => emit({ type: 'mic-sample', level: speechLevel(micIndex++ * .08) });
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

  function connect() {
    pairing = false;
    linked = true;
    emit({ type: 'connected' });
    later(SETTINGS_READ_MS, () => emit({ type: 'settings-read' }));
    clearInterval(fpsTimer);
    fpsTimer = setInterval(sampleFps, FPS_SAMPLE_MS);
  }
  function unlink(reason: 'disconnect' | 'restart' | 'lost') {
    linked = false;
    clearLater();
    clearInterval(fpsTimer);
    stopStreams();
    emit({ type: 'disconnected', reason });
  }

  return {
    demo: true,
    name: SIMULATED_DEVICE_NAME,
    id: SIMULATED_DEVICE_ID,
    firmwareCommit: SIMULATED_FIRMWARE_COMMIT,
    get capabilities() { return { ...capabilities }; },
    micSamples: initialMicSamples(),
    pair() {
      if (pairing || linked) return;
      pairing = true;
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
      if (change.setting === 'recenter') later(WRITE_MS, () => emit({ type: 'orientation', sample: { pitch: 0, roll: 0 } }));
      // A newer write replaces the pending one; only its result is reported.
      clearTimeout(writeTimer);
      writeTimer = setTimeout(() => {
        writeTimer = undefined;
        const ok = !failNext;
        failNext = false;
        emit({ type: 'write-result', ok });
      }, WRITE_MS);
    },
    refresh() { /* the mockup's Refresh only re-renders the list */ },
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
      emit({ type: 'capabilities', capabilities: { ...capabilities } });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      clearLater();
      clearTimeout(writeTimer);
      clearInterval(fpsTimer);
      stopStreams();
      listeners.clear();
    },
  };
}
