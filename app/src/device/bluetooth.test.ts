import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFakeBluetooth, type FakeBluetoothOptions } from '../../tests/support/fakeBluetooth';
import { createSession, type Session } from '../state/session';
import { createBleDevice, ORIENTATION_STALE_MS, RESTART_WAIT_MS } from './bluetooth';
import { UUIDS } from './protocol';
import { bleRowViews } from './raw';
import type { Device, DeviceEvent } from './types';

// The Web Bluetooth adapter against a fake GATT server (tests/support/fakeBluetooth.ts), through the
// session the app uses. Fake timers drive the 50 ms GATT gaps, settle delays and retries.

let fake: ReturnType<typeof createFakeBluetooth>;
let device: Device;
let session: Session;
let events: DeviceEvent[];

function setup(options: FakeBluetoothOptions = {}) {
  fake = createFakeBluetooth(UUIDS, options);
  device = createBleDevice({ bluetooth: fake.bluetooth, log: () => {}, now: () => Date.now() });
  events = [];
  device.subscribe(event => events.push(event));
  session = createSession(device);
}
const settle = () => vi.advanceTimersByTimeAsync(10_000);
const types = () => events.map(event => event.type === 'pairing-step' || event.type === 'pairing-log' ? event.type + ':' + event.message : event.type);
async function paired(options: FakeBluetoothOptions = {}) {
  setup(options);
  session.pair();
  await settle();
  fake.state.writes.length = 0;
  events.length = 0;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  session?.dispose();
  vi.useRealTimers();
});

describe('pairing', () => {
  test('opens the chooser synchronously, then connects, subscribes and reads every setting', async () => {
    setup();
    session.pair();
    // requestDevice runs inside the tap, before any await.
    expect(fake.state.calls).toEqual(['requestDevice']);
    await settle();
    expect(types()).toEqual([
      'pairing-step:Searching...', 'pairing-log:device: KMMX-Fursuit', 'pairing-step:Connecting...', 'pairing-step:Loading...',
      'pairing-step:Syncing...', 'pairing-log:read  21 characteristics', 'fps', 'orientation', 'viseme-scores', 'pairing-step:Reading...',
      'pairing-step:Connected!', 'info', 'capabilities', 'connected', 'settings-read',
      // No orientation packet for two seconds: the reading clears.
      'orientation',
    ]);
    for (const name of ['displayFps', 'orientation', 'visemeStatus', 'visemeScores']) expect(fake.state.listenerCount(name)).toBe(1);
    expect(fake.state.maxInFlight).toBeLessThanOrEqual(1);
    // Real values replace the mockup defaults.
    expect(session.status.value.long).toBe('Connected');
    expect(session.deviceName).toBe('KMMX V4');
    expect(session.deviceId).toBe('fAkEiD0123456789abcdEF==');
    expect(session.firmwareCommit).toBe('0123456789ab');
    expect(session.expression.value).toEqual({ eyes: 'Heart', mouth: 'Pout' });
    expect(session.settings.value.display).toMatchObject({ displayBrightness: 60, horn: 40, cheek: 50, cheekColor: '#315bdc', led: '#c0f4ff', thickness: 50 });
    expect(session.settings.value.cooling.fan).toBe(70);
    expect(session.settings.value.lip).toMatchObject({ lipEnabled: true, gate: 900, size: 1.5, response: 'Smooth', AH: 3.5 });
    expect(session.settings.value.motion).toMatchObject({ tap: true, boop: false, tapSensitivity: 30, glitchIntensity: 60 });
    expect(session.capabilities.value).toEqual({ fan: true, faceSize: true });
    expect(session.orientation.value.ready).toBe(false);
    fake.state.notify('orientation', fake.state.get('orientation'));
    expect(session.orientation.value).toEqual({ pitch: 12.3, roll: -8.1, ready: true });
    expect(session.fps.value.at(-1)).toBe(58);
    // Reading writes nothing.
    expect(fake.state.writes).toEqual([]);
  });

  test('a cancelled chooser returns the splash to idle with the reason, and Connect works again', async () => {
    setup({ cancelChooser: true });
    expect(session.pair()).toBe(true);
    await settle();
    expect(session.pairingStage.value).toBe('idle');
    expect(session.pairing.value.error).toBe('No suit chosen.');
    expect(session.pair()).toBe(true);
  });

  test('V2 board: no fan, no face sizes, orientation unsupported, no outdated-firmware notice', async () => {
    await paired({ v2: true });
    setup({ v2: true });
    session.pair();
    await settle();
    expect(types()).toContain('pairing-log:read  19 characteristics');
    expect(types()).not.toContain('notice');
    expect(session.deviceName).toBe('KMMX V2');
    expect(session.capabilities.value).toEqual({ fan: false, faceSize: false });
    expect(session.orientation.value.ready).toBe(false);
    // Fan writes have nowhere to go; the panel hides the fan, but a stray write reports failure rather than hanging.
    session.toggleFan();
    await settle();
    expect(session.connection.value.writeError).toBe(true);
  });
});

describe('writes', () => {
  test('a library selection writes its index; busy until the result', async () => {
    await paired();
    session.selectExpression('eyes', 'Angry');
    expect(session.connection.value.busy).toBe(true);
    await settle();
    expect(fake.state.writes).toEqual([['faceState', '01 04 03']]);
    expect(session.connection.value).toMatchObject({ busy: false, writeError: false });
  });

  test('every control area maps to the root controller bytes', async () => {
    await paired();
    session.setLipSync(false);
    session.toggleSlots();
    session.changeSetting('effect', 'Dual spiral');
    session.changeSetting('direction', 'Reverse');
    session.changeSetting('faceEye', 150);
    session.changeSetting('petting', false);
    session.changeSetting('response', 'Snappy');
    session.changeSetting('AH', 2);
    session.cycleFan();
    session.cycleBrightness();
    session.fireReaction('glitch');
    session.fireReaction('hearts');
    await settle();
    expect(fake.state.writes).toEqual([
      ['viseme', '00'],
      ['slotMachineEnable', '01'],
      // Effect and direction: one Display effect record (the second change merged into the queued write).
      ['displayEffect', '01 04 c0 f4 ff 42 76 ff 80 80 01'],
      ['faceSizes', '96 64 5a'],
      ['motionEnableFlags', '0d'],
      ['visemeSettings', '02 00 00 61 44 00 00 c0 3f 00'],
      ['visemeScales', '02 c8 00 82 00 96 00 6e 00 64 00'],
      ['fanSpeed', '64'],
      ['lighting', '01 50 28 32 31 5b dc 69 ed ff'],
      ['glitchTrigger', '32'],
    ]);
    expect(fake.state.maxInFlight).toBe(1);
    expect(session.connection.value).toMatchObject({ busy: false, writeError: false });
  });

  test('writes are serialized: one in flight, one result once the queue drains', async () => {
    await paired();
    fake.state.holdWrites = true;
    session.selectExpression('eyes', 'Sad');
    session.selectExpression('eyes', 'Cry');
    session.changeSetting('horn', 90);
    await vi.advanceTimersByTimeAsync(500);
    expect(fake.state.inFlight).toBe(1);
    expect(fake.state.writes).toEqual([]);
    const results = () => events.filter(event => event.type === 'write-result');
    for (let i = 0; i < 3; i++) { fake.state.release(); await vi.advanceTimersByTimeAsync(100); }
    await settle();
    // Sad was still waiting when Cry came, so only the latest eye is sent.
    expect(fake.state.writes).toEqual([['faceState', '01 08 03'], ['lighting', '01 3c 5a 32 31 5b dc 69 ed ff']]);
    expect(fake.state.maxInFlight).toBe(1);
    expect(results()).toEqual([{ type: 'write-result', ok: true }]);
    expect(session.connection.value.busy).toBe(false);
  });

  test('a slider drag sends throttled writes and never builds a backlog', async () => {
    await paired();
    fake.state.holdWrites = true;
    // 30 input events over 300 ms while the suit is slow to answer.
    for (let i = 0; i < 30; i++) {
      session.dragSetting('horn', 10 + i);
      await vi.advanceTimersByTimeAsync(10);
    }
    // The first write is in flight; everything after it merged into one queued write.
    expect(fake.state.inFlight).toBe(1);
    for (let i = 0; i < 5; i++) { fake.state.release(); await vi.advanceTimersByTimeAsync(100); }
    session.commitSetting('horn');
    for (let i = 0; i < 3; i++) { fake.state.release(); await vi.advanceTimersByTimeAsync(100); }
    await settle();
    // Horn is byte 2 of the Lighting record.
    const horn = fake.state.writes.filter(([name]) => name === 'lighting').map(([, hex]) => parseInt(hex.split(' ')[2]!, 16));
    expect(horn[0]).toBe(10);
    expect(horn.at(-1)).toBe(39);
    expect(horn.length).toBeLessThanOrEqual(4);
    expect(fake.state.maxInFlight).toBe(1);
    expect(session.connection.value).toMatchObject({ busy: false, writeError: false });
  });

  test('a failed write shows the notice; the next change succeeds', async () => {
    await paired();
    fake.state.failNextWrite = 'faceState';
    session.selectExpression('eyes', 'Smile');
    await settle();
    expect(session.connection.value.writeError).toBe(true);
    expect(session.status.value.long).toBe('Update failed');
    expect(session.notice.value?.message).toBe("Couldn't update KMMX V4. Try the change again.");
    session.selectExpression('eyes', 'Neutral');
    await settle();
    expect(session.connection.value.writeError).toBe(false);
    expect(fake.state.writes.at(-1)).toEqual(['faceState', '01 00 03']);
  });

  test('lip-sync tuning is read back; a mismatch is a failure', async () => {
    await paired();
    session.changeSetting('gate', 1200);
    await settle();
    expect(session.connection.value.writeError).toBe(false);
    expect(fake.state.reads.slice(-2)).toEqual(['visemeSettings', 'visemeStatus']);
    // The suit keeps its old value (rejected): the readback differs.
    fake.state.ignoreNextWrite = 'visemeSettings';
    session.changeSetting('gate', 1300);
    await settle();
    expect(session.connection.value.writeError).toBe(true);
  });

  test('Refresh reads every setting again', async () => {
    await paired();
    fake.state.set('fanSpeed', [20]);
    session.refresh();
    await settle();
    expect(session.settings.value.cooling.fan).toBe(20);
  });
});

describe('grouped records (firmware 3.0)', () => {
  test('connecting reads 12 settings characteristics, the face, lighting and effect as one record each', async () => {
    await paired();
    const settingsReads = fake.state.reads.filter(name => !['displayFps', 'orientation', 'visemeStatus', 'visemeScores', 'firmwareCommit'].includes(name));
    expect(settingsReads).toEqual([
      'faceState', 'viseme', 'slotMachineEnable', 'lighting', 'displayEffect',
      'motionEnableFlags', 'tapSensitivity', 'glitchIntensity', 'fanSpeed', 'faceSizes', 'visemeSettings', 'visemeScales',
    ]);
  });

  test('a change touching several fields of one record is one write, read back', async () => {
    await paired();
    session.changeSetting('cheek', 20);
    session.changeSetting('effect', 'Dual spiral');
    session.selectExpression('eyes', 'Neutral');
    await settle();
    expect(fake.state.writes).toEqual([
      ['lighting', '01 3c 28 14 31 5b dc 69 ed ff'],
      ['displayEffect', '01 04 c0 f4 ff 42 76 ff 80 80 00'],
      ['faceState', '01 00 03'],
    ]);
    // Each record is read back once after its write.
    expect(fake.state.reads.slice(-3)).toEqual(['lighting', 'displayEffect', 'faceState']);
    expect(session.notice.value).toBeFalsy();
  });

  test('a record the firmware rejects is a failed write', async () => {
    await paired();
    fake.state.ignoreNextWrite = 'lighting';
    session.changeSetting('horn', 90);
    await settle();
    expect(session.connection.value.writeError).toBe(true);
    expect(session.notice.value).toBeTruthy();
  });

  test('firmware before 3.0 cannot pair: the splash says to update it', async () => {
    setup({ noRecords: true });
    session.pair();
    await settle();
    expect(session.pairingStage.value).toBe('idle');
    expect(session.pairing.value.error).toBe("Update the suit's firmware to 3.0 to use this panel.");
  });
});

describe('raw values (Bluetooth details)', () => {
  test('every readable characteristic keeps the bytes the suit sent; notifications replace them; a write is marked', async () => {
    await paired();
    const rows = () => bleRowViews(device.raw);
    expect(rows()).toHaveLength(17);
    const row = (label: string) => rows().find(r => r.label === label)!;
    expect(row('Lighting (display, horn, cheek, background, sparkle)')).toMatchObject({ value: '60 · 40 · 50 · #315BDC · #69EDFF', source: 'read' });
    expect(row('Display FPS (measured / target)').value).toBe('58 / 60');
    expect(row('Viseme status (gate, shape, opening, RMS)').value).toBe('Closed · AH · 0/60 · RMS 120');
    fake.state.notify('visemeScores', [255, 51, 0, 0, 0]);
    expect(row('Viseme scores (AH EE OH OO TH)')).toMatchObject({ value: '255 · 51 · 0 · 0 · 0', source: 'notify' });
    // A plain write shows as sent until a read; a record is read back right after its write.
    session.changeSetting('fan', 25);
    session.changeSetting('horn', 25);
    await settle();
    expect(row('Fan speed')).toMatchObject({ value: '25', source: 'write' });
    expect(row('Lighting (display, horn, cheek, background, sparkle)')).toMatchObject({ value: '60 · 25 · 50 · #315BDC · #69EDFF', source: 'read' });
    session.refresh();
    await settle();
    expect(row('Fan speed')).toMatchObject({ value: '25', source: 'read' });
  });

  test('the bytes go with the link', async () => {
    await paired();
    session.disconnect();
    expect(device.raw.size).toBe(0);
  });
});

describe('telemetry', () => {
  test('suit microphone: lip meter, live readings, scores and faults', async () => {
    await paired();
    session.setView({ lipPage: true });
    const status = (rms: number, opening: number, mic = 0) => {
      const v = new DataView(new ArrayBuffer(16));
      v.setUint8(0, 3); v.setFloat32(5, rms, true); v.setUint8(9, rms >= 900 ? 1 : 0); v.setUint8(11, opening); v.setUint8(14, mic);
      return [...new Uint8Array(v.buffer)];
    };
    fake.state.notify('visemeStatus', status(1500.4, 30));
    expect(session.micLevel.value).toBe(1500.4);
    expect(session.lipMeter.value?.level).toBe(50);
    expect(session.lipStatusText.value).toBe('');
    expect(session.mouthShape.value).toBe('AH');
    fake.state.notify('visemeScores', [255, 51, 0, 0, 0]);
    expect(session.scores.value).toEqual([100, 20, 0, 0, 0]);
    expect(session.ranked.value).toEqual(['AH', 'EE']);
    fake.state.notify('visemeStatus', status(0, 0, 2));
    expect(session.micStatus.value).toBe('init-error');
    expect(session.lipStatusText.value).toBe("The suit's microphone didn't start. Restart the controller to use lip sync.");
    fake.state.notify('visemeStatus', status(10, 0, 1));
    expect(session.lipStatusText.value).toBe("The suit's microphone isn't responding. Lip sync resumes when it recovers.");
    // Off the Lip sync page the history stops moving.
    session.setView({ lipPage: false });
    fake.state.notify('visemeStatus', status(5000, 60));
    expect(session.micLevel.value).toBe(10);
  });

  test('orientation goes stale after two seconds; Recenter asks the suit and shows what it reports next', async () => {
    await paired();
    const packet = (pitch: number, roll: number) => {
      const v = new DataView(new ArrayBuffer(10));
      v.setUint8(0, 2); v.setUint8(1, 2); v.setFloat32(2, pitch, true); v.setFloat32(6, roll, true);
      return [...new Uint8Array(v.buffer)];
    };
    fake.state.notify('orientation', packet(20, 5));
    session.recenter();
    // Nothing changes on the panel until the suit's next reading.
    expect(session.orientation.value).toEqual({ pitch: 20, roll: 5, ready: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(fake.state.writes).toContainEqual(['orientationRecenter', '01']);
    expect(session.orientation.value).toEqual({ pitch: 0, roll: 0, ready: true });
    fake.state.notify('orientation', packet(5.04, -2));
    expect(session.orientation.value).toEqual({ pitch: 5, roll: -2, ready: true });
    await vi.advanceTimersByTimeAsync(ORIENTATION_STALE_MS);
    expect(session.orientation.value.ready).toBe(false);
    fake.state.notify('orientation', [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(session.orientation.value.ready).toBe(false);
  });
});

describe('link', () => {
  test('a dropped link opens Device disconnected; Reconnect uses the same device without the chooser', async () => {
    await paired();
    fake.state.drop();
    expect(session.connection.value.connected).toBe(false);
    expect(session.lostCount.value).toBe(1);
    expect(session.fps.value).toEqual([]);
    for (const name of ['displayFps', 'orientation', 'visemeStatus', 'visemeScores']) expect(fake.state.listenerCount(name)).toBe(0);
    session.selectExpression('eyes', 'Sad');
    await settle();
    expect(fake.state.writes).toEqual([]);

    fake.state.calls.length = 0;
    session.connect();
    expect(session.status.value.long).toBe('Connecting…');
    await settle();
    expect(fake.state.calls).toEqual(['gatt.connect']);
    expect(session.status.value.long).toBe('Connected');
    // No duplicate listeners after reconnecting.
    for (const name of ['displayFps', 'orientation', 'visemeStatus', 'visemeScores']) expect(fake.state.listenerCount(name)).toBe(1);
    session.selectExpression('eyes', 'Sad');
    await settle();
    expect(fake.state.writes).toEqual([['faceState', '01 05 03']]);
  });

  test('after a page reload, Reconnect finds the permitted suit with getDevices (no chooser)', async () => {
    setup({ permitted: true });
    session.connect();
    await settle();
    expect(fake.state.calls).toEqual(['getDevices', 'gatt.connect']);
    expect(session.connection.value).toMatchObject({ connected: true, loading: false });
    expect(session.deviceName).toBe('KMMX V4');
  });

  test('an unreachable remembered suit fails once, then Reconnect opens the chooser', async () => {
    setup({ permitted: true });
    fake.state.unreachable = true;
    session.connect();
    await settle();
    expect(session.connection.value).toMatchObject({ connected: false, connecting: false });
    expect(session.notice.value?.message).toBe("Couldn't connect: Connection attempt failed.");
    fake.state.unreachable = false;
    fake.state.calls.length = 0;
    session.connect();
    await settle();
    expect(fake.state.calls).toEqual(['requestDevice', 'gatt.connect']);
    expect(session.connection.value.connected).toBe(true);
  });

  test('Disconnect is not a lost link', async () => {
    await paired();
    session.disconnect();
    await settle();
    expect(session.status.value.long).toBe('Disconnected');
    expect(session.lostCount.value).toBe(0);
    expect(fake.state.connected()).toBe(false);
  });

  test('Restart writes the reboot command and reconnects', async () => {
    await paired();
    session.restart();
    expect(session.status.value.long).toBe('Disconnected · restarting');
    await vi.advanceTimersByTimeAsync(RESTART_WAIT_MS - 1);
    expect(fake.state.writes).toEqual([['reboot', '01']]);
    expect(session.lostCount.value).toBe(0);
    await settle();
    expect(session.status.value.long).toBe('Connected');
  });

  test('dispose removes every listener and closes the link', async () => {
    await paired();
    session.dispose();
    for (const name of ['displayFps', 'orientation', 'visemeStatus', 'visemeScores']) expect(fake.state.listenerCount(name)).toBe(0);
    expect(fake.state.calls.at(-1)).toBe('gatt.disconnect');
    expect(fake.state.connected()).toBe(false);
  });
});

test('optional visor calibration reads back the controller after a preview', async () => {
  await paired({ boop: true });
  const settings = { empty: 152, touch: 34, release: 80, activation: 150, full: 900 };
  const row = () => bleRowViews(device.raw).find(r => r.name === 'boopCalibration');
  expect(row()).toMatchObject({
    label: 'Boop calibration', uuid: '63fd1f40-2748-4c99-9f24-5870b254bd01',
    value: expect.stringContaining('152 mm · Proximity 0 · Empty 200 mm · Touch 50 mm'),
  });
  const preview = session.boopCalibration!(settings);
  await settle();
  expect(await preview).toMatchObject({ settings, calibrated: true, dirty: true });
  expect(row()?.value).toContain('Calibrated (unsaved)');
  expect(fake.state.writes).toEqual([['boopCalibration', '01 05 98 22 50 00 96 00 84 03']]);
});

test('boop telemetry is notify-only, scoped to listeners, and released on disconnect', async () => {
  await paired({ boop: true, boopTelemetry: true });
  const name = 'boopTelemetry';
  const sample = [1, 1, 48, 0, 255, 3];
  const receive = vi.fn();
  expect(fake.state.listenerCount(name)).toBe(0);
  const stop = session.boopTelemetry!(receive);
  await settle();
  expect(fake.state.reads).not.toContain(name);
  fake.state.notify(name, sample.slice(1));
  fake.state.notify(name, [2, ...sample.slice(1)]);
  expect(receive).not.toHaveBeenCalled();
  fake.state.notify(name, sample);
  expect(receive).toHaveBeenCalledWith({ status: 1, mm: 48, error: 0, proximity: 1023 });
  expect(bleRowViews(device.raw).find(r => r.name === name)).toMatchObject({
    value: '48 mm · Proximity 1023', source: 'notify',
    uuid: 'edefd0f6-9848-48a3-bddf-e31a42a016f7 · notify',
  });
  stop();
  fake.state.notify(name, sample);
  expect(receive).toHaveBeenCalledTimes(1);
  session.boopTelemetry!(receive);
  await settle();
  expect(fake.state.listenerCount(name)).toBe(1);
  fake.state.notify(name, sample);
  expect(receive).toHaveBeenCalledTimes(2);
  fake.state.drop();
  expect(fake.state.listenerCount(name)).toBe(0);
});

test('legacy visor signals telemetry unavailable and keeps calibration readable', async () => {
  await paired({ boop: true });
  const receive = vi.fn();
  session.boopTelemetry!(receive)();
  expect(receive).toHaveBeenCalledWith(undefined);
  const result = session.boopCalibration!();
  await settle();
  expect(await result).toMatchObject({ mm: 152 });
});
