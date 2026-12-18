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
    const list = rows({ visemeStatus: [3, 1, 0, 1, 0, ...f32(812.44), 1, 2, 30, 0, 0, 0, 0], displayBrightness: [73] });
    expect(list.map(row => row.label)).toEqual(['Display brightness', 'Viseme status']);
    expect(list[0]).toMatchObject({ value: '73', bytes: '49', uuid: '9fdfd124-966b-44f7-8331-778c4d1512fc' });
    expect(list[1]!.uuid).toBe('b9725d03-7546-4e0b-9b91-486e25012a02 · notify');
    expect(list[1]!.value).toBe('v3 · gate open · shape OH · opening 30/60 · RMS 812.4 · revision 1/1 · mic ready · result OK');
  });

  test('plain values stay on the wire scale: 0–255 brightness and effect options are not percentages', () => {
    expect(value('cheekPanelBrightness', [129])).toBe('129');
    expect(value('displayEffectOption1', [0])).toBe('0');
    expect(value('viseme', [1])).toBe('1 (on)');
    expect(value('displayEffectOption3', [1])).toBe('1 (inverted)');
    expect(value('displayColorMode', [1])).toBe('1 (Spiral)');
    expect(value('displayColorMode', [9])).toBe('9');
  });

  test('records: colours, flags, face sizes, FPS, orientation, scores, settings and scales', () => {
    expect(value('cheekBgColor', [0x31, 0x5b, 0xdc])).toBe('#315BDC');
    expect(value('motionEnableFlags', [0x09])).toBe('0x09 (tap, upside down)');
    expect(value('motionEnableFlags', [0])).toBe('0x00 (none)');
    expect(value('faceSizes', [110, 100, 90])).toBe('eye 110 · mouth 100 · nose 90');
    expect(value('displayFps', [58, 60])).toBe('58 of 60 fps');
    expect(value('orientation', [2, 2, 0, 0, 0x34, 0xc2, 0, 0, 0xb4, 0x42])).toBe('v2 · ready · pitch -45.0° · roll 90.0°');
    expect(value('orientation', [2, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('v2 · unsupported');
    expect(value('orientation', [2, 1, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('v2 · unavailable');
    expect(value('visemeScores', [255, 51, 0, 0, 7])).toBe('AH 255 · EE 51 · OH 0 · OO 0 · TH 7');
    expect(value('visemeSettings', [0x02, 0x00, 0x00, 0x2f, 0x44, 0x00, 0x00, 0x80, 0x3f, 0x01])).toBe('v2 · threshold 700 · gain 1 · response 1 (Natural)');
    expect(value('visemeScales', [2, ...u16(350), ...u16(130), ...u16(150), ...u16(110), ...u16(100)])).toBe('v2 · AH 350 · EE 130 · OH 150 · OO 110 · TH 100');
    expect(value('firmwareCommit', [...new TextEncoder().encode('0123456789ab-dirty')])).toBe('0123456789ab-dirty');
  });

  test('bytes that do not match the layout say so instead of guessing', () => {
    expect(value('orientation', [2, 2, 0])).toBe('Unexpected 3 bytes');
    expect(value('faceSizes', [100])).toBe('Unexpected 1 byte');
    expect(rows({ displayBrightness: [] })[0]).toMatchObject({ value: 'Unexpected 0 bytes', bytes: '(none)' });
  });

  test('a value the panel wrote is marked as such', () => {
    expect(rows({ hornLedBrightness: [40] }, 'write')[0]!.source).toBe('write');
  });

  test('write-only commands are never listed', () => {
    const names = BLE_ROWS.map(([name]) => name);
    for (const name of ['reboot', 'glitchTrigger', 'slotMachineSpin', 'orientationRecenter'] as const) expect(names).not.toContain(name);
    expect(names).toHaveLength(27);
  });
});
