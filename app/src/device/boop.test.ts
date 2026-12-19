import { expect, test } from 'vitest';
import { decodeBoop, encodeBoop, validBoop } from './boop';

test('boop settings and diagnostics use little endian v1 records', () => {
  const settings = { empty: 200, touch: 50, release: 80, activation: 150, full: 900 };
  const bytes = Uint8Array.of(1, 1, 48, 0, 255, 3, 200, 50, 80, 0, 150, 0, 132, 3, 0, 1, 88, 2, 1, 49);
  expect(decodeBoop(new DataView(bytes.buffer))).toEqual({
    settings, status: 1, mm: 48, error: 0, proximity: 1023, result: 0, calibrated: true, age: 600, dirty: true, median: 49,
  });
  expect(encodeBoop(settings)).toEqual(Uint8Array.of(1, 5, ...bytes.slice(6, 14)));
  expect(encodeBoop('empty')).toEqual(Uint8Array.of(1, 1));
  expect(encodeBoop('touch')).toEqual(Uint8Array.of(1, 2));
  expect(encodeBoop('save')).toEqual(Uint8Array.of(1, 3));
  expect(encodeBoop('reset')).toEqual(Uint8Array.of(1, 4));
  expect(validBoop({ ...settings, empty: 55 })).toBe(true);
  for (const patch of [{ empty: 54 }, { full: 1023 }, { release: 150 }, { full: 150 }, { touch: NaN }]) {
    expect(() => encodeBoop({ ...settings, ...patch })).toThrow();
  }
  expect(() => decodeBoop(new DataView(bytes.buffer, 0, 19))).toThrow();
  bytes[0] = 2;
  expect(() => decodeBoop(new DataView(bytes.buffer))).toThrow();
});
