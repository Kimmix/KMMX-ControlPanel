import type { Capabilities, Device, DeviceEvent, DeviceListener, PairingPercent } from './types';

// A simulated KMMX V4 with the mockup's timings (docs/REFERENCE.md › Transitions and timers).
// It owns the pairing timers, the simulated telemetry, the capability flags and the write results.

export const SIMULATED_DEVICE_NAME = 'KMMX V4';
/** Characteristics read during pairing (the mockup's Bluetooth details list). */
export const CHARACTERISTIC_COUNT = 25;
/** A write keeps the device busy this long, then reports its result. */
export const WRITE_MS = 450;
/** Reading every setting after the link is up. */
export const SETTINGS_READ_MS = 700;
export const FPS_SAMPLE_MS = 250;
export const LIP_METER_MS = 140;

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

export interface SimulatorOptions {
  /** Randomness for telemetry; tests pass a fixed sequence. */
  random?: () => number;
  capabilities?: Partial<Capabilities>;
}

export function createSimulator({ random = Math.random, capabilities }: SimulatorOptions = {}): Device {
  const listeners = new Set<DeviceListener>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let telemetry: ReturnType<typeof setInterval>[] = [];
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let pairing = false;
  let failNext = false;

  // FPS shape: 60 fps target, a rare dip to 36–48 fps for 6–19 samples, smoothed.
  const fpsTarget = 60;
  let fpsLast = fpsTarget;
  let fpsDip = 0;

  const emit = (event: DeviceEvent) => { for (const listener of [...listeners]) listener(event); };
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
    timers.add(timer);
  };

  function sampleFps() {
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

  function connect() {
    pairing = false;
    emit({ type: 'connected' });
    later(SETTINGS_READ_MS, () => emit({ type: 'settings-read' }));
    telemetry = [setInterval(sampleFps, FPS_SAMPLE_MS), setInterval(sampleLipMeter, LIP_METER_MS)];
  }

  return {
    name: SIMULATED_DEVICE_NAME,
    capabilities: { fan: true, faceSize: true, ...capabilities },
    pair() {
      if (pairing) return;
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
    write() {
      // A newer write replaces the pending one; only its result is reported.
      clearTimeout(writeTimer);
      writeTimer = setTimeout(() => {
        writeTimer = undefined;
        const ok = !failNext;
        failNext = false;
        emit({ type: 'write-result', ok });
      }, WRITE_MS);
    },
    failNextWrite(on) { failNext = on; },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      clearTimeout(writeTimer);
      telemetry.forEach(clearInterval);
      telemetry = [];
      listeners.clear();
    },
  };
}
