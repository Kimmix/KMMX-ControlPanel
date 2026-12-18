import { describe, expect, test } from 'vitest';
import type { CharacteristicName } from './protocol';
import { BLE_ROWS, bleRowViews, type RawValue } from './raw';

// Bluetooth details decodes each characteristic's bytes in the firmware's units (BLE_INTERFACE.md).

const f32 = (value: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, value, true); return [0, 1, 2, 3].map(i => b.getUint8(i)); };
const u16 = (value: number) => [value & 255, value >> 8];
const rows = (entries: Partial<Record<CharacteristicName, number[]>>, source: RawValue['source'] = 'read') =>
  bleRowViews(new Map(Object.entries(entries).map(([name, bytes]) => [name as CharacteristicName, { bytes: Uint8Array.from(bytes), source }])));
const value = (name: CharacteristicName, bytes: number[]) => rows({ [name]: bytes })[0]!.value;

describe('Bluetooth details', () => {
  test('lists only characteristics that carried bytes, in the fixed order, with UUID and hex', () => {
    const list = rows({ visemeStatus: [3, 1, 0, 1, 0, ...f32(812.44), 1, 2, 30, 0, 0, 0, 0], tapSensitivity: [73] });
    expect(list.map(row => row.label)).toEqual(['Tap sensitivity', 'Viseme status (gate, shape, opening, RMS)']);
    expect(list[0]).toMatchObject({ value: '73', bytes: '49', uuid: 'a1a2a3a4-b1b2-4c1c-d1d2-e1e2e3e4e5f3' });
    expect(list[1]!.uuid).toBe('b9725d03-7546-4e0b-9b91-486e25012a02 · notify');
    expect(list[1]!.value).toBe('Open · OH · 30/60 · RMS 812.4');
  });

  test('plain values as sent; names for known values, the number otherwise', () => {
    expect(value('fanSpeed', [70])).toBe('70');
    expect(value('viseme', [1])).toBe('On');
    expect(value('viseme', [0])).toBe('Off');
    expect(value('slotMachineEnable', [7])).toBe('7');
    // Thickness and speed stay 0–255 inside Display effect; an unknown mode or face shows its number.
    expect(value('displayEffect', [1, 9, 0, 0, 0, 0, 0, 0, 0, 255, 0])).toBe('9 · #000000 · #000000 · 0 · 255 · Normal');
    expect(value('faceState', [1, 200, 3])).toBe('200 · Pout');
  });

  test('records: colours, flags, face sizes, FPS, orientation, scores, settings and scales', () => {
    expect(value('motionEnableFlags', [0x09])).toBe('Tap, upside down');
    expect(value('motionEnableFlags', [0])).toBe('None');
    expect(value('faceSizes', [110, 100, 90])).toBe('110 · 100 · 90');
    expect(value('displayFps', [58, 60])).toBe('58 / 60');
    expect(value('orientation', [2, 2, 0, 0, 0x34, 0xc2, 0, 0, 0xb4, 0x42])).toBe('−45.0° 90.0°');
    expect(value('orientation', [2, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('Unsupported');
    expect(value('orientation', [2, 1, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('Unavailable');
    expect(value('visemeScores', [255, 51, 0, 0, 7])).toBe('255 · 51 · 0 · 0 · 7');
    expect(value('visemeSettings', [0x02, 0x00, 0x00, 0x2f, 0x44, 0x00, 0x00, 0x80, 0x3f, 0x01])).toBe('700 · 1.00× · Natural');
    expect(value('visemeScales', [2, ...u16(350), ...u16(130), ...u16(150), ...u16(110), ...u16(100)])).toBe('350 · 130 · 150 · 110 · 100');
    expect(value('faceState', [1, 0, 0])).toBe('Neutral · Neutral');
    expect(value('lighting', [1, 0x50, 0x0f, 0x0f, 0xff, 0x44, 0x6c, 0xf9, 0x82, 0x6c])).toBe('80 · 15 · 15 · #FF446C · #F9826C');
    expect(value('displayEffect', [1, 1, 0xff, 0x44, 0x6c, 0x42, 0x76, 0xff, 0x80, 0xc8, 1])).toBe('Spiral · #FF446C · #4276FF · 128 · 200 · Inverted');
    expect(value('displayEffect', [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('Unknown version 2');
    expect(value('firmwareCommit', [...new TextEncoder().encode('0123456789ab-dirty')])).toBe('0123456789ab-dirty');
  });

  test('viseme status adds only what needs attention', () => {
    const status = (accepted: number, applied: number, mic: number, result: number) =>
      value('visemeStatus', [3, accepted, 0, applied, 0, ...f32(120), 0, 0, 0, 0, 0, mic, result]);
    expect(status(2, 2, 0, 0)).toBe('Closed · AH · 0/60 · RMS 120');
    expect(status(3, 2, 1, 1)).toBe('Closed · AH · 0/60 · RMS 120 · Applying · Mic read error · Invalid');
    expect(status(2, 2, 2, 3)).toBe('Closed · AH · 0/60 · RMS 120 · Mic init error · Audio error');
  });

  test('bytes that do not match the layout say so instead of guessing', () => {
    expect(value('orientation', [2, 2, 0])).toBe('Unexpected 3 bytes');
    expect(value('faceSizes', [100])).toBe('Unexpected 1 byte');
    expect(rows({ fanSpeed: [] })[0]).toMatchObject({ value: 'Unexpected 0 bytes', bytes: '(none)' });
    expect(value('lighting', [1, 60, 40])).toBe('Unexpected 3 bytes');
    expect(value('orientation', [1, 2, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('Unknown version 1');
  });

  test('a value the panel wrote is marked as such', () => {
    expect(rows({ faceState: [1, 2, 3] }, 'write')[0]!.source).toBe('write');
  });

  test('write-only commands are never listed', () => {
    const names = BLE_ROWS.map(([name]) => name);
    for (const name of ['reboot', 'glitchTrigger', 'slotMachineSpin', 'orientationRecenter'] as const) expect(names).not.toContain(name);
    expect(names).toHaveLength(17);
  });
});
