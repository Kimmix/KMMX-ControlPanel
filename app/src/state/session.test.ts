import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSimulator } from '../device/simulator';
import type { Device, DeviceEvent } from '../device/types';
import { connectionStatus, DISCONNECTED } from './connection';
import { createSession, LIVE_WRITE_MS, type Session } from './session';
import { SETTINGS_DEFAULTS } from './defaults';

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

describe('connection demo controls', () => {
  test('disconnect clears the FPS history and the lip meter; reconnect reads settings again', () => {
    connect();
    vi.advanceTimersByTime(1000);
    expect(session.fps.value.length).toBeGreaterThan(0);
    expect(session.lipMeter.value).not.toBeNull();
    session.disconnect();
    expect(session.status.value.short).toBe('Disconnected');
    expect(session.fps.value).toEqual([]);
    expect(session.lipMeter.value).toBeNull();
    expect(session.connection.value.paired).toBe(true);

    session.connect();
    expect(session.status.value).toEqual({ long: 'Connecting…', short: 'Connecting…' });
    vi.advanceTimersByTime(600);
    expect(session.status.value.short).toBe('Reading…');
    vi.advanceTimersByTime(700);
    expect(session.status.value.short).toBe('Connected');
  });

  test('lose connection clears busy and the error, then Reconnect recovers', () => {
    connect();
    session.failNextWrite(true);
    session.selectExpression('eyes', 'Sad');
    vi.advanceTimersByTime(450);
    expect(session.connection.value.writeError).toBe(true);
    session.loseConnection();
    expect(session.connection.value).toMatchObject({ connected: false, busy: false, writeError: false });
    session.connect();
    vi.advanceTimersByTime(1300);
    expect(session.status.value.short).toBe('Connected');
  });

  test('restart walks through restarting, connecting, reading and connected', () => {
    connect();
    session.restart();
    expect(session.status.value).toEqual({ long: 'Disconnected · restarting', short: 'Restarting…' });
    session.connect(); // Reconnect is unavailable while restarting
    vi.advanceTimersByTime(899);
    expect(session.status.value.short).toBe('Restarting…');
    vi.advanceTimersByTime(1);
    expect(session.status.value.short).toBe('Connecting…');
    vi.advanceTimersByTime(600);
    expect(session.status.value.short).toBe('Reading…');
    vi.advanceTimersByTime(700);
    expect(session.status.value.short).toBe('Connected');
  });

  test('fan support off and on is reported as a capability', () => {
    session.setCapability('fan', false);
    expect(session.capabilities.value).toEqual({ fan: false, faceSize: true });
    session.setCapability('faceSize', false);
    session.setCapability('fan', true);
    expect(session.capabilities.value).toEqual({ fan: true, faceSize: false });
  });

  test('offer an update is a flag of its own', () => {
    expect(session.updateOffered.value).toBe(false);
    session.offerUpdate();
    expect(session.updateOffered.value).toBe(true);
  });
});

describe('lip meter streaming', () => {
  test('stops ticking under reduced motion and while Settings hides the face', () => {
    connect();
    const reading = () => session.lipMeter.value;
    vi.advanceTimersByTime(140);
    const a = reading();
    session.setView({ reducedMotion: true });
    const b = reading();
    vi.advanceTimersByTime(2000);
    expect(reading()).toBe(b);
    session.setView({ reducedMotion: false, face: false });
    vi.advanceTimersByTime(2000);
    expect(reading()).toBe(b);
    expect(a).not.toBeNull();
    session.setView({ face: true });
    vi.advanceTimersByTime(140);
    expect(reading()).not.toBe(b);
  });

  test('lip sync off clears the meter', () => {
    connect();
    session.setLipSync(false);
    expect(session.lipMeter.value).toBeNull();
  });
});

describe('settings', () => {
  test('a slider moves locally and writes on commit', () => {
    connect();
    const write = vi.spyOn(device, 'write');
    session.setSetting('horn', 40);
    expect(session.settings.value.display.horn).toBe(40);
    expect(write).not.toHaveBeenCalled();
    session.commitSetting('horn');
    expect(write).toHaveBeenCalledWith({ setting: 'config', changes: { horn: 40 } });
  });

  test('dragging writes at once, then at most every LIVE_WRITE_MS with the latest value; commit saves', () => {
    const saved: unknown[] = [];
    session.dispose();
    session = createSession(device, { onCommit: changes => saved.push(changes) });
    connect();
    const write = vi.spyOn(device, 'write');
    const sent = () => write.mock.calls.map(([change]) => (change as unknown as { changes: { horn: number } }).changes.horn);
    session.dragSetting('horn', 10);
    expect(sent()).toEqual([10]);
    session.dragSetting('horn', 11);
    vi.advanceTimersByTime(50);
    session.dragSetting('horn', 12);
    expect(sent()).toEqual([10]);
    vi.advanceTimersByTime(LIVE_WRITE_MS - 50);
    expect(sent()).toEqual([10, 12]);
    // Release before the next tick: the pending throttled write is replaced by the commit.
    session.dragSetting('horn', 13);
    session.commitSetting('horn');
    vi.advanceTimersByTime(LIVE_WRITE_MS * 3);
    expect(sent()).toEqual([10, 12, 13]);
    // Only the release is saved as a preference.
    expect(saved).toEqual([{ horn: 13 }]);
  });

  test('a suit that reads a different noise gate gets the saved one back', () => {
    session.dispose();
    let listener!: (event: DeviceEvent) => void;
    const subscribe = device.subscribe.bind(device);
    vi.spyOn(device, 'subscribe').mockImplementation(next => { listener = next; return subscribe(next); });
    session = createSession(device, { initial: { gate: 900 } });
    connect();
    const write = vi.spyOn(device, 'write');
    listener({ type: 'settings-read', values: { gate: 700 } });
    expect(session.settings.value.lip.gate).toBe(900);
    expect(write).toHaveBeenCalledWith({ setting: 'config', changes: { gate: 900 } });
    // A later commit is the new saved value; a read that matches it sends nothing.
    session.dragSetting('gate', 1200);
    session.commitSetting('gate');
    write.mockClear();
    listener({ type: 'settings-read', values: { gate: 1200 } });
    expect(write).not.toHaveBeenCalled();
    // The default counts as nothing saved: the suit's own value stays.
    session.resetSettings(['gate']);
    write.mockClear();
    listener({ type: 'settings-read', values: { gate: 900 } });
    expect(write).not.toHaveBeenCalled();
    expect(session.settings.value.lip.gate).toBe(900);
  });

  test('colour rules: led follows into led2 under Gradient; a colour ends a rainbow effect', () => {
    session.setSetting('led', '#00ff00');
    expect(session.settings.value.display).toMatchObject({ led: '#00ff00', led2: '#00ff00' });
    session.setSetting('led2', '#0000ff');
    session.setSetting('led', '#ff0000');
    expect(session.settings.value.display).toMatchObject({ led: '#ff0000', led2: '#0000ff' });
    session.changeSetting('effect', 'Plasma');
    session.setSetting('led2', '#123456');
    expect(session.settings.value.display.effect).toBe('Gradient');
    session.changeSetting('effect', 'Dual spiral');
    session.setSetting('led', '#abcdef');
    expect(session.settings.value.display.effect).toBe('Dual spiral');
  });

  test('palettes: applying switches a rainbow to Gradient', () => {
    session.changeSetting('effect', 'Radial');
    session.applyPalette({ led: '#c0f4ff', led2: '#4276ff', cheekColor: '#315bdc', sparkle: '#69edff' });
    expect(session.settings.value.display).toMatchObject({ led: '#c0f4ff', led2: '#4276ff', cheekColor: '#315bdc', sparkle: '#69edff', effect: 'Gradient' });
  });

  test('reset restores the listed keys only', () => {
    session.setSetting('faceEye', 150);
    session.setSetting('horn', 60);
    session.resetSettings(['faceEye', 'faceMouth', 'faceNose']);
    expect(session.settings.value.display.faceEye).toBe(100);
    expect(session.settings.value.display.horn).toBe(60);
  });

  test('quick tiles cycle fan through the Cooling presets, and brightness', () => {
    const fans: number[] = [];
    for (let i = 0; i < 4; i++) { session.cycleFan(); fans.push(session.settings.value.cooling.fan); }
    expect(fans).toEqual([60, 100, 0, 30]);
    const levels: number[] = [];
    for (let i = 0; i < 4; i++) { session.cycleBrightness(); levels.push(session.settings.value.display.displayBrightness); }
    expect(levels).toEqual([100, 25, 50, 80]);
    session.toggleGestures();
    expect(Object.values(session.settings.value.motion).filter(v => v === true)).toHaveLength(0);
    session.toggleGestures();
    expect(session.settings.value.motion).toMatchObject({ tap: true, petting: true, tilt: true, upsideDown: true, boop: true });
  });

  test('fan power returns to the last running speed', () => {
    session.changeSetting('fan', 55);
    session.toggleFan();
    expect(session.settings.value.cooling.fan).toBe(0);
    session.toggleFan();
    expect(session.settings.value.cooling.fan).toBe(55);
  });

  test('a failed lip sync write shows on the Lip sync page only', () => {
    connect();
    session.failNextWrite(true);
    session.commitSetting('gate', 'lip-page');
    vi.advanceTimersByTime(450);
    expect(session.lipStatusText.value).toBe("Couldn't save the last lip sync change. Try again.");
    session.selectExpression('eyes', 'Sad');
    vi.advanceTimersByTime(450);
    expect(session.lipFailed.value).toBe(false);
    expect(session.lipStatusText.value).toBe('Sample level is at or above the noise gate.');
  });

  test('defaults match the mockup', () => {
    expect(session.settings.value).toEqual(SETTINGS_DEFAULTS);
  });
});

describe('reactions', () => {
  test('blink squashes the eye twice and ends after 480 ms; Slots turns off', () => {
    session.toggleSlots();
    session.fireReaction('blink');
    expect(session.slots.value).toBe(false);
    const faces: (string | null | undefined)[] = [];
    for (const at of [0, 160, 320, 480]) {
      vi.advanceTimersByTime(at - (faces.length ? [0, 160, 320, 480][faces.length - 1]! : 0));
      faces.push(session.reaction.value?.face);
    }
    expect(faces).toEqual(['blink', null, 'blink', null]);
    expect(session.reaction.value?.firing).toBe(false);
  });

  test('a new reaction replaces the playing one', () => {
    session.fireReaction('hearts');
    vi.advanceTimersByTime(100);
    session.fireReaction('glitch');
    vi.advanceTimersByTime(949);
    expect(session.reaction.value).toMatchObject({ name: 'glitch', face: 'glitch', firing: true });
    vi.advanceTimersByTime(1);
    expect(session.reaction.value).toMatchObject({ face: null, firing: false });
  });
});
