import { expect, test } from 'vitest';
import { easeToward } from './useSmoothed';

test('eases like 1.0: quick to rise, slower to fall, and snaps when close', () => {
  // One 16 ms frame covers ~47% of a rise (25 ms) but only ~16% of a fall (90 ms).
  expect(easeToward(0, 100, 16)).toBeCloseTo(100 * (1 - Math.exp(-16 / 25)));
  expect(easeToward(100, 0, 16)).toBeCloseTo(100 * Math.exp(-16 / 90));
  expect(easeToward(12.98, 13, 16)).toBe(13);
  expect(easeToward(5, 5, 16)).toBe(5);
  // A first frame (no time elapsed) doesn't move.
  expect(easeToward(0, 100, 0)).toBe(0);
});
