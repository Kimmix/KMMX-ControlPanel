import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSimulator, WRITE_MS } from './simulator';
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
      [3800, 'pairing-log', 'read  25 characteristics'],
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

  test('telemetry starts once connected', () => {
    device.pair();
    vi.advanceTimersByTime(4700);
    expect(events.some(({ event }) => event.type === 'fps')).toBe(false);
    vi.advanceTimersByTime(250);
    expect(events.filter(({ event }) => event.type === 'fps')).toHaveLength(1);
    const meter = events.find(({ event }) => event.type === 'lip-meter')?.event;
    expect(meter).toMatchObject({ type: 'lip-meter', level: 50 });
    if (meter?.type === 'lip-meter') expect(meter.columns).toHaveLength(7);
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
