import { expect, test } from 'vitest';
import { validBoop } from '../../device/boop';
import { BoopLearner, previewReadings, previewSignal } from './boopLearning';

function setup() {
  const learner = new BoopLearner();
  let time = 0;
  function feed(mm: number, count: number) {
    for (let i = 0; i < count; i++) learner.add(mm, time += 33);
  }
  function boop(mm: number) {
    feed(115, 10);
    feed(92, 2);
    feed(mm, 6);
    feed(115, 8);
  }
  return { learner, feed, boop, gap: () => { time += 700; } };
}

test('learns from complete cycles with jitter and excludes atypical depths', () => {
  const { learner, boop } = setup();
  [41,42,5,40,41,42].forEach(boop);
  expect(learner.result?.stable).toBe(true);
  expect(learner.accepted).toBe(5);
  expect(learner.ready).toBe(false);
  [41,85,40,42].forEach(boop);
  expect(learner.ready).toBe(true);
  expect(learner.ignored).toBe(2);
  expect(learner.result?.settings).toMatchObject({ empty: 115, touch: 41 });
  expect(validBoop(learner.result!.settings!)).toBe(true);
});

test('spikes, held contacts and a gap cannot complete a boop', () => {
  const { learner, feed, gap } = setup();
  feed(115, 12);
  feed(0, 1);
  feed(115, 12);
  feed(40, 50);
  expect(learner.accepted).toBe(0);
  gap();
  feed(115, 12);
  feed(42, 5);
  feed(255, 1);
  feed(115, 12);
  expect(learner.accepted).toBe(0);
  expect(learner.ignored).toBe(2);
});

test('inconsistent presses do not produce a stable result', () => {
  const { learner, boop } = setup();
  [20,85,22,86,21,84,20,85].forEach(boop);
  expect(learner.result?.stable).toBe(false);
});

test('preview leaves firmware headroom for too-close readings', () => {
  const settings = { empty: 115, touch: 41, release: 60, activation: 160, full: 930 };
  expect([115,78,41,37,36].map(mm => previewSignal(mm, settings))).toEqual([0,511,1022,1022,1023]);
});

test('preview waits for a sustained release after median filtering', () => {
  const settings = { empty: 115, touch: 41, release: 60, activation: 160, full: 930 };
  const samples = Array.from({ length: 11 }, (_, i) => ({ mm: i < 5 ? 41 : 115, time: i * 34, value: 0 }));
  expect(previewReadings(samples.slice(0, 10), settings).active).toBe(true);
  expect(previewReadings(samples, settings).active).toBe(false);
});
