import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { bleRowViews } from './raw';
import { headAngles } from './localSensors';
import { CHARACTERISTIC_COUNT, CONNECT_MS, createSimulator, initialMicSamples, LIP_METER_MS, MOTION_SAMPLE_MS, RESTART_MS, SETTINGS_READ_MS, speechLevel, WRITE_MS } from './simulator';
import type { Device, DeviceEvent } from './types';

let device: Device;
let events: { at: number; event: DeviceEvent }[];
let start: number;

beforeEach(() => {
  vi.useFakeTimers();
  start = Date.now();
  events = [];
  device = createSimulator({ random: () => .5 });
  device.subscribe(event => events.push({ at: Date.now() - start, event }));
});
afterEach(() => {
  device.dispose();
  vi.useRealTimers();
});

const pairingEvents = () => events.filter(({ event }) => event.type !== 'fps' && event.type !== 'lip-meter');
const types = () => events.map(({ at, event }) => [at, event.type]);
function paired() {
  device.pair();
  vi.advanceTimersByTime(5400);
  events.length = 0;
  start = Date.now();
}

describe('pairing', () => {
  test('runs the mockup sequence with its cumulative timings', () => {
    device.pair();
    vi.advanceTimersByTime(5400);
    expect(pairingEvents().map(({ at, event }) => [at, event.type, 'percent' in event ? event.percent : 'message' in event ? event.message : ''])).toEqual([
      [0, 'pairing-step', 30],
      [1500, 'pairing-log', 'device: KMMX V4'],
      [1700, 'pairing-step', 50],
      [2600, 'pairing-step', 65],
      [3300, 'pairing-step', 75],
      [3800, 'pairing-log', 'read  15 characteristics'],
      [4000, 'pairing-step', 90],
      [4700, 'pairing-step', 100],
      [4700, 'connected', ''],
      [5400, 'settings-read', ''],
    ]);
  });

  test('a second pair() while pairing starts nothing new', () => {
    device.pair();
    vi.advanceTimersByTime(100);
    device.pair();
    vi.advanceTimersByTime(5400);
    expect(pairingEvents().filter(({ event }) => event.type === 'pairing-step')).toHaveLength(6);
  });

  test('FPS telemetry starts once connected', () => {
    device.pair();
    vi.advanceTimersByTime(4700);
    expect(events.some(({ event }) => event.type === 'fps')).toBe(false);
    vi.advanceTimersByTime(250);
    expect(events.filter(({ event }) => event.type === 'fps')).toHaveLength(1);
  });

  test('dispose stops every timer', () => {
    device.pair();
    device.dispose();
    vi.advanceTimersByTime(10_000);
    expect(events).toEqual([]);
  });
});

describe('writes', () => {
  test('report success after 450 ms', () => {
    device.write({ setting: 'eyeState', value: 2 });
    vi.advanceTimersByTime(WRITE_MS - 1);
    expect(events).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(events).toEqual([{ at: 450, event: { type: 'write-result', ok: true } }]);
  });

  test('fail once when armed, then recover', () => {
    device.failNextWrite(true);
    device.write({ setting: 'eyeState', value: 2 });
    vi.advanceTimersByTime(WRITE_MS);
    device.write({ setting: 'eyeState', value: 3 });
    vi.advanceTimersByTime(WRITE_MS);
    expect(events.map(({ event }) => event)).toEqual([{ type: 'write-result', ok: false }, { type: 'write-result', ok: true }]);
  });

  test('a newer write replaces the pending one', () => {
    device.write({ setting: 'eyeState', value: 1 });
    vi.advanceTimersByTime(300);
    device.write({ setting: 'eyeState', value: 2 });
    vi.advanceTimersByTime(300);
    expect(events).toEqual([]);
    vi.advanceTimersByTime(150);
    expect(events).toEqual([{ at: 750, event: { type: 'write-result', ok: true } }]);
  });
});

describe('raw values (Bluetooth details)', () => {
  test('a connected simulator holds the bytes of every readable characteristic it models', () => {
    paired();
    const rows = bleRowViews(device.raw);
    expect(rows).toHaveLength(CHARACTERISTIC_COUNT);
    expect(rows.find(row => row.name === 'displayFps')!.value).toMatch(/^\d+ \/ 60$/);
    expect(rows.find(row => row.name === 'firmwareCommit')!.value).toBe('a1b2c3d4e5f6-dirty');
  });

  test('accepted writes change the bytes; a failed one does not; capabilities hide their rows', () => {
    paired();
    device.write({ setting: 'config', changes: { cheek: 50 } });
    vi.advanceTimersByTime(WRITE_MS);
    expect(device.raw.get('lighting')).toEqual({ bytes: Uint8Array.of(1, 80, 15, 50, 0xff, 0x44, 0x6c, 0xf9, 0x82, 0x6c), source: 'write' });
    device.failNextWrite(true);
    device.write({ setting: 'config', changes: { cheek: 10 } });
    vi.advanceTimersByTime(WRITE_MS);
    expect(device.raw.get('lighting')!.bytes[3]).toBe(50);
    device.setCapability('fan', false);
    expect(device.raw.has('fanSpeed')).toBe(false);
    device.disconnect();
    expect(device.raw.size).toBe(0);
  });
});

describe('streams', () => {
  test('the lip meter streams every 140 ms only while live, and shows one reading when still', () => {
    paired();
    device.stream('lip-meter', 'live');
    const meters = () => events.filter(({ event }) => event.type === 'lip-meter');
    expect(meters()).toHaveLength(1);
    const first = meters()[0]?.event;
    expect(first).toMatchObject({ type: 'lip-meter', level: 50 });
    if (first?.type === 'lip-meter') expect(first.columns).toHaveLength(7);
    vi.advanceTimersByTime(140 * 3);
    expect(meters()).toHaveLength(4);
    // Reduced motion or a hidden face page: the reading stays, nothing ticks.
    device.stream('lip-meter', 'still');
    vi.advanceTimersByTime(2000);
    expect(meters()).toHaveLength(4);
    device.stream('lip-meter', 'off');
    device.stream('lip-meter', 'still');
    expect(meters()).toHaveLength(5);
  });

  test('nothing streams without a link', () => {
    device.stream('lip-meter', 'live');
    device.stream('mic-sample', 'live');
    vi.advanceTimersByTime(1000);
    expect(events).toEqual([]);
  });

  test('the microphone sample run continues the speech curve every 80 ms', () => {
    paired();
    device.stream('mic-sample', 'live');
    vi.advanceTimersByTime(160);
    expect(events.filter(({ event }) => event.type === 'mic-sample').map(({ event }) => 'level' in event && event.level)).toEqual([speechLevel(64 * .08), speechLevel(65 * .08)]);
  });

  test('the sample run starts with 64 samples ending at 1840', () => {
    const samples = initialMicSamples();
    expect(samples).toHaveLength(64);
    expect(samples[0]).toBe(speechLevel(0));
    expect(samples.at(-1)).toBe(1840);
  });
});

describe('connection', () => {
  test('disconnect stops telemetry; connect takes 600 ms, then 700 ms of reading', () => {
    paired();
    device.stream('lip-meter', 'live');
    device.disconnect();
    events.length = 0;
    vi.advanceTimersByTime(1000);
    expect(events).toEqual([]);
    device.connect();
    vi.advanceTimersByTime(CONNECT_MS + SETTINGS_READ_MS);
    expect(types().filter(([, type]) => type !== 'fps')).toEqual([[1000, 'connecting'], [1600, 'connected'], [2300, 'settings-read']]);
  });

  test('restart: disconnected now, connecting after 900 ms, connected 600 ms later', () => {
    paired();
    device.restart();
    vi.advanceTimersByTime(RESTART_MS + CONNECT_MS + SETTINGS_READ_MS);
    expect(types().filter(([, type]) => type !== 'fps')).toEqual([[0, 'disconnected'], [900, 'connecting'], [1500, 'connected'], [2200, 'settings-read']]);
    expect(events[0]?.event).toEqual({ type: 'disconnected', reason: 'restart' });
  });

  test('lose connection (demo) drops the link', () => {
    paired();
    device.loseConnection();
    expect(events.map(({ event }) => event)).toEqual([{ type: 'disconnected', reason: 'lost' }]);
    vi.advanceTimersByTime(1000);
    expect(events).toHaveLength(1);
  });

  test('capability toggles report the new set', () => {
    device.setCapability('fan', false);
    device.setCapability('fan', false);
    expect(events.map(({ event }) => event)).toEqual([{ type: 'capabilities', capabilities: { fan: false, faceSize: true } }]);
    expect(device.capabilities.fan).toBe(false);
  });
});

describe('local sensors (demo)', () => {
  async function withSensors(angles: { pitch: number; roll: number }, rms: number, fail?: Error) {
    const stopped: string[] = [];
    const sim = createSimulator({
      random: () => .5,
      sensors: {
        motion: () => (fail ? Promise.reject(fail) : Promise.resolve({ read: () => angles, stop: () => stopped.push('motion') })),
        mic: () => Promise.resolve({ read: () => rms, stop: () => stopped.push('mic') }),
      },
    });
    const seen: DeviceEvent[] = [];
    sim.subscribe(event => seen.push(event));
    sim.pair();
    await vi.advanceTimersByTimeAsync(5400);
    seen.length = 0;
    return { sim, seen, stopped };
  }

  test('the motion sensor turns on by itself when pairing, and stays off once Simulate turns it off', async () => {
    const { sim, seen, stopped } = await withSensors({ pitch: 0, roll: 0 }, 0);
    vi.advanceTimersByTime(MOTION_SAMPLE_MS);
    expect(seen).toContainEqual({ type: 'orientation', sample: { pitch: 0, roll: 0 } });
    sim.useLocalSensor('motion', false);
    expect(stopped).toEqual(['motion']);
    sim.disconnect();
    sim.connect();
    await vi.advanceTimersByTimeAsync(CONNECT_MS);
    expect(seen.at(-1)).not.toEqual({ type: 'local-sensors', sensors: { motion: true, mic: false } });
    expect(seen.filter(e => e.type === 'local-sensors').at(-1)).toEqual({ type: 'local-sensors', sensors: { motion: false, mic: false } });
    sim.dispose();
  });

  test('without a motion sensor pairing says nothing and the sample angles stay', async () => {
    const { sim, seen } = await withSensors({ pitch: 0, roll: 0 }, 0, new Error('This device has no motion sensor.'));
    expect(seen.filter(e => e.type === 'notice' || e.type === 'local-sensors' || e.type === 'orientation')).toEqual([]);
    sim.dispose();
  });

  test('the motion sensor streams angles relative to where it was turned on, and recenter re-levels them', async () => {
    const angles = { pitch: 20, roll: 170 };
    const { sim, seen } = await withSensors(angles, 0);
    angles.pitch = 30; angles.roll = -170;
    vi.advanceTimersByTime(MOTION_SAMPLE_MS);
    expect(seen.filter(e => e.type === 'orientation').at(-1)).toEqual({ type: 'orientation', sample: { pitch: 10, roll: 20 } });
    sim.write({ setting: 'recenter' });
    vi.advanceTimersByTime(WRITE_MS + MOTION_SAMPLE_MS);
    expect(seen.filter(e => e.type === 'orientation').at(-1)).toEqual({ type: 'orientation', sample: { pitch: 0, roll: 0 } });
    sim.dispose();
  });

  test('the microphone feeds the sample stream and the lip meter, and turning it off stops it', async () => {
    const { sim, seen, stopped } = await withSensors({ pitch: 0, roll: 0 }, 4000);
    sim.useLocalSensor('mic', true);
    await vi.advanceTimersByTimeAsync(0);
    sim.stream('mic-sample', 'live');
    sim.stream('lip-meter', 'live');
    vi.advanceTimersByTime(LIP_METER_MS);
    expect(seen).toContainEqual({ type: 'mic-sample', level: 4000 });
    expect(seen.find(e => e.type === 'lip-meter')).toMatchObject({ level: 50 });
    sim.useLocalSensor('mic', false);
    expect(stopped).toEqual(['mic']);
    expect(seen.at(-1)).toEqual({ type: 'local-sensors', sensors: { motion: true, mic: false } });
    sim.dispose();
  });

  test('a sensor turned on in Simulate that fails says why and stays off', async () => {
    const { sim, seen } = await withSensors({ pitch: 0, roll: 0 }, 0, new Error('This device has no motion sensor.'));
    sim.useLocalSensor('motion', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([
      { type: 'notice', message: 'This device has no motion sensor.' },
      { type: 'local-sensors', sensors: { motion: false, mic: false } },
    ]);
    sim.dispose();
  });
});

describe('headAngles', () => {
  const round = ({ pitch, roll }: { pitch: number; roll: number }) => ({ pitch: Math.round(pitch) || 0, roll: Math.round(roll) || 0 });
  test('an upright phone is level; tipping the top away looks up; tilting right rolls right', () => {
    expect(round(headAngles(90, 0))).toEqual({ pitch: 0, roll: 0 });
    expect(round(headAngles(110, 0))).toEqual({ pitch: 20, roll: 0 });
    expect(round(headAngles(70, 0))).toEqual({ pitch: -20, roll: 0 });
    expect(round(headAngles(0, 90))).toEqual({ pitch: 0, roll: 90 });
  });
});
