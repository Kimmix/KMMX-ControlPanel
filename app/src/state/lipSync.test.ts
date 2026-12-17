import { expect, test } from 'vitest';
import { initialMicSamples } from '../device/simulator';
import { SETTINGS_DEFAULTS } from './defaults';
import { lipStatus, micStats, rankVisemes, visemeScores } from './lipSync';

test('scores at the defaults: base × sensitivity, ranked', () => {
  const scores = visemeScores(1840, SETTINGS_DEFAULTS.lip);
  expect(scores).toEqual([77, 27, 24, 13, 7]);
  expect(rankVisemes(scores)).toEqual(['AH', 'EE', 'OH', 'OO', 'TH']);
});

test('below the gate every score is 0', () => {
  expect(visemeScores(600, SETTINGS_DEFAULTS.lip)).toEqual([0, 0, 0, 0, 0]);
  expect(rankVisemes([0, 0, 0, 0, 0])).toEqual([]);
});

test('scores cap at 100', () => {
  expect(visemeScores(5000, { ...SETTINGS_DEFAULTS.lip, AH: 5 })[0]).toBe(100);
});

test('stats of the opening sample run', () => {
  const stats = micStats(initialMicSamples());
  expect(stats.min).toBeGreaterThanOrEqual(230);
  expect(stats.max).toBeLessThanOrEqual(10000);
  expect(stats.avg).toBeGreaterThan(stats.min);
});

test('status text, first match wins', () => {
  const base = { lipFailed: false, lipEnabled: true, connected: true, gate: 700, level: 1840 };
  expect(lipStatus({ ...base, lipFailed: true, lipEnabled: false })).toMatch(/^Couldn't save/);
  expect(lipStatus({ ...base, lipEnabled: false, connected: false })).toBe('Lip sync is off. Manual mouth controls are enabled.');
  expect(lipStatus({ ...base, connected: false })).toBe('Controller disconnected. Waiting for microphone status.');
  expect(lipStatus({ ...base, gate: 2000 })).toBe('Sample level is below the noise gate.');
  expect(lipStatus(base)).toBe('Sample level is at or above the noise gate.');
});
