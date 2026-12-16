const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stageFor, nextStep, STEPS } = require('../src/core/splash-scan.js');

test('every progress message app.js and ble.js send maps to the right scan state', () => {
  const calls = [
    [0, undefined, 'idle'],
    [30, 'Reconnecting...', 'search'],
    [30, 'Searching...', 'search'],
    [50, 'Connecting...', 'connect'],
    [50, 'Retrying (1/2)...', 'retry'],
    [50, 'Retrying (2/2)...', 'retry'],
    [65, 'Loading...', 'load'],
    [75, 'Syncing...', 'load'],
    [90, 'Reading...', 'load'],
    [100, 'Connected!', 'done'],
    [0, 'Connection Failed', 'fail'],
    [0, 'Failed', 'fail'],
    [0, 'Cancelled', 'cancel'],
    [0, 'Bluetooth off', 'off'],
    [0, 'Bluetooth blocked', 'fail'],
    [0, 'Bluetooth on', 'idle'],
  ];
  for (const [percent, text, stage] of calls) assert.equal(stageFor(percent, text), stage, `${percent} ${text}`);
});

test('the fill creeps towards the next real step and stops at the last', () => {
  assert.equal(nextStep(50), 65);
  assert.equal(nextStep(65), 75);
  assert.equal(nextStep(90), 100);
  assert.equal(nextStep(100), 100);
  assert.deepEqual(STEPS, [...STEPS].sort((a, b) => a - b));
});

test('ble.js still reports the steps the scan expects', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/core/ble.js'), 'utf8');
  for (const step of STEPS) assert.match(source, new RegExp(`updateBLEProgress\\(${step}\\b`), `step ${step}`);
});
