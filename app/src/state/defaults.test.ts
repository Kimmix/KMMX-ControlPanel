import { describe, expect, test } from 'vitest';
import { rangePosition, rangeValue, RANGES, type RangeKey } from './defaults';

describe('slider curves', () => {
  test('a curved slider puts its mid value at the middle of the track and keeps both ends', () => {
    for (const key of ['gate', 'size', 'horn', 'AH'] as const) {
      const { min, max, mid } = RANGES[key];
      expect(rangePosition(key, mid)).toBeCloseTo(.5);
      expect(rangeValue(key, 0)).toBe(min);
      expect(rangeValue(key, 1)).toBe(max);
    }
  });

  test('mouth size is an exact log scale: ½× and 2× sit equally either side of 1×', () => {
    expect(rangePosition('size', .5) + rangePosition('size', 2)).toBeCloseTo(1);
  });

  test('the noise gate gives the low end most of the track', () => {
    expect(rangePosition('gate', 700)).toBeGreaterThan(.5);
    expect(rangePosition('gate', 5000)).toBeGreaterThan(.85);
  });

  test('value → position → value comes back to the same step', () => {
    for (const key of ['gate', 'size', 'displayBrightness', 'OO', 'fan'] as RangeKey[]) {
      const { min, max, step }: { min: number; max: number; step: number } = RANGES[key];
      for (let v = min; v <= max; v = +(v + step * 7).toFixed(6)) {
        expect(rangeValue(key, Math.round(rangePosition(key, v) * 1e6) / 1e6)).toBeCloseTo(v, 6);
      }
    }
  });

  test('linear sliders stay straight', () => {
    expect(rangePosition('fan', 35)).toBeCloseTo(.35);
    expect(rangeValue('fan', .6)).toBe(60);
  });
});
