import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSimulator } from '../device/simulator';
import type { Device } from '../device/types';
import { connectionStatus, DISCONNECTED } from './connection';
import { createSession, type Session } from './session';

let device: Device;
let session: Session;

beforeEach(() => {
  vi.useFakeTimers();
  device = createSimulator({ random: () => .5 });
  session = createSession(device);
});
afterEach(() => {
  session.dispose();
  vi.useRealTimers();
});

/** Pair and wait until every setting has been read. */
function connect() {
  session.pair();
  vi.advanceTimersByTime(4700 + 700);
}

describe('pairing', () => {
  test('moves through the splash steps and connects', () => {
    expect(session.pair()).toBe(true);
    expect(session.pairingStage.value).toBe('idle');
    vi.advanceTimersByTime(0);
    expect(session.pairingStage.value).toBe('search');
    expect(session.pair()).toBe(false); // a tap while pairing only jolts the field

    vi.advanceTimersByTime(1700);
    expect(session.pairingStage.value).toBe('connect');
    expect(session.pairing.value.lines.map(line => line.text + (line.status ? '  ' + line.status : ''))).toEqual([
      '[00.00] Searching...  ok',
      '[01.50] device: KMMX V4',
      '[01.70] Connecting...',
    ]);

    vi.advanceTimersByTime(3000 - 1);
    expect(session.status.value.short).toBe('Disconnected');
    vi.advanceTimersByTime(1);
    expect(session.pairingStage.value).toBe('done');
    expect(session.pairing.value.lines.at(-1)).toMatchObject({ text: '[04.70] Connected!', final: true });
    expect(session.connection.value).toMatchObject({ connected: true, paired: true, loading: true });
    expect(session.status.value).toEqual({ long: 'Reading settings…', short: 'Reading…' });

    vi.advanceTimersByTime(700);
    expect(session.status.value).toEqual({ long: 'Connected', short: 'Connected' });
  });
});

describe('selecting an expression', () => {
  test('offline: the preview state changes and the write is skipped', () => {
    const write = vi.spyOn(device, 'write');
    expect(session.selectExpression('eyes', 'Heart')).toBe(true);
    expect(session.expression.value.eyes).toBe('Heart');
    expect(write).not.toHaveBeenCalled();
    expect(session.connection.value.busy).toBe(false);
    expect(session.status.value.short).toBe('Disconnected');
  });

  test('while settings are still being read, the write is skipped', () => {
    session.pair();
    vi.advanceTimersByTime(4700);
    const write = vi.spyOn(device, 'write');
    session.selectExpression('eyes', 'Sad');
    expect(write).not.toHaveBeenCalled();
    expect(session.expression.value.eyes).toBe('Sad');
  });

  test('connected: busy for 450 ms, then connected again', () => {
    connect();
    const write = vi.spyOn(device, 'write');
    session.selectExpression('eyes', 'Heart');
    expect(write).toHaveBeenCalledWith({ setting: 'eyeState', value: 2 });
    expect(session.expression.value.eyes).toBe('Heart');
    expect(session.status.value).toEqual({ long: 'Updating settings…', short: 'Updating…' });
    vi.advanceTimersByTime(449);
    expect(session.connection.value.busy).toBe(true);
    vi.advanceTimersByTime(1);
    expect(session.connection.value.busy).toBe(false);
    expect(session.status.value.short).toBe('Connected');
    expect(session.notice.value).toBeNull();
  });

  test('a failed write shows one notice; the second change recovers', () => {
    connect();
    session.failNextWrite(true);
    session.selectExpression('eyes', 'Angry');
    vi.advanceTimersByTime(450);
    expect(session.status.value).toEqual({ long: 'Update failed', short: 'Update failed' });
    expect(session.notice.value?.message).toBe("Couldn't update KMMX V4. Try the change again.");
    expect(session.failNext.value).toBe(false);
    const first = session.notice.value;

    session.selectExpression('eyes', 'Smile');
    expect(session.status.value.short).toBe('Updating…');
    vi.advanceTimersByTime(450);
    expect(session.status.value.short).toBe('Connected');
    expect(session.connection.value.writeError).toBe(false);
    // One-shot: the recovery raised no new notice.
    expect(session.notice.value).toBe(first);
    session.dismissNotice(first!.id);
    expect(session.notice.value).toBeNull();
  });

  test('mouths are locked while lip sync drives the mouth', () => {
    expect(session.selectExpression('mouth', 'Wah')).toBe(false);
    session.setLipSync(false);
    expect(session.selectExpression('mouth', 'Wah')).toBe(true);
    expect(session.expression.value).toEqual({ eyes: 'Neutral', mouth: 'Wah' });
  });

  test('selecting turns the slot machine off', () => {
    session.toggleSlots();
    expect(session.slots.value).toBe(true);
    session.selectExpression('eyes', 'Cry');
    expect(session.slots.value).toBe(false);
  });
});

test('connection labels follow the mockup order', () => {
  const at = (patch: Partial<typeof DISCONNECTED>) => connectionStatus({ ...DISCONNECTED, ...patch });
  expect(at({})).toEqual({ long: 'Disconnected', short: 'Disconnected' });
  expect(at({ connecting: true })).toEqual({ long: 'Connecting…', short: 'Connecting…' });
  expect(at({ restarting: true })).toEqual({ long: 'Disconnected · restarting', short: 'Restarting…' });
  expect(at({ connected: true, loading: true, writeError: true })).toEqual({ long: 'Reading settings…', short: 'Reading…' });
  expect(at({ connected: true, writeError: true, busy: true })).toEqual({ long: 'Update failed', short: 'Update failed' });
  expect(at({ connected: true, busy: true })).toEqual({ long: 'Updating settings…', short: 'Updating…' });
  expect(at({ connected: true })).toEqual({ long: 'Connected', short: 'Connected' });
});
