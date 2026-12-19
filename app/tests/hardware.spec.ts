import { expect, test, type Page } from '@playwright/test';
import { UUIDS } from '../src/device/protocol';
import { createFakeBluetooth, type FakeBluetoothOptions, type FakeBluetoothState } from './support/fakeBluetooth';
import { preparePage } from './support/page-setup';

// Live-hardware mode with a fake navigator.bluetooth injected into the page (tests/support/fakeBluetooth.ts):
// pair, read real values, write bytes, lose the link and reconnect, lip sync from the suit's microphone,
// a microphone fault, V2 boards, reconnecting after a reload, the debug log and the way into the demo.

const DESKTOP = { width: 1440, height: 900 };
test.use({ viewport: DESKTOP });

type FakeWindow = Window & { __fakeBt: FakeBluetoothState };

/** Replace navigator.bluetooth before the app starts. Runs again on every load (a reload gets a fresh suit). */
async function installFake(page: Page, options: FakeBluetoothOptions = {}) {
  await page.addInitScript({
    content: `(() => {
      const fake = (${createFakeBluetooth.toString()})(${JSON.stringify(UUIDS)}, ${JSON.stringify(options)});
      Object.defineProperty(Navigator.prototype, 'bluetooth', { configurable: true, get: () => fake.bluetooth });
      window.__fakeBt = fake.state;
    })();`,
  });
}
const fakeState = <T>(page: Page, read: (state: FakeBluetoothState) => T) =>
  page.evaluate(`(${read.toString()})(window.__fakeBt)`) as Promise<T>;
const writes = (page: Page) => fakeState(page, s => s.writes);
const calls = (page: Page) => fakeState(page, s => s.calls);
const notify = (page: Page, name: string, bytes: number[]) =>
  page.evaluate(([n, b]) => (window as unknown as FakeWindow).__fakeBt.notify(n, b), [name, bytes] as const);

const device = (page: Page, model = 'KMMX V4') => page.getByRole('button', { name: new RegExp('^' + model + ' · ') });
const tiles = (page: Page) => page.getByRole('group', { name: 'Quick settings' });

/** Viseme status v3 packet: RMS, gate, opening, mic fault. */
function status(rms: number, opening: number, mic = 0): number[] {
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 3); v.setFloat32(5, rms, true); v.setUint8(9, opening ? 1 : 0); v.setUint8(11, opening); v.setUint8(14, mic);
  return [...new Uint8Array(v.buffer)];
}

async function pair(page: Page, model = 'KMMX V4') {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 15_000 });
  await expect(device(page, model)).toHaveAccessibleName(model + ' · Connected', { timeout: 10_000 });
}
async function idle(page: Page) {
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await preparePage(page);
});
test.afterEach(() => { expect(errors).toEqual([]); });

test('pair, read the suit, write an expression, lose the link and reconnect', async ({ page }) => {
  await installFake(page);
  await page.goto('/');
  // Real-suit mode: the demo link shows; the simulator's demo controls do not.
  await expect(page.getByRole('link', { name: 'No suit nearby? Try the demo' })).toBeVisible();
  await pair(page);
  expect(await calls(page)).toEqual(['requestDevice', 'gatt.connect']);

  // Values read from the suit replace the mockup defaults: eye 2 (Heart), mouth 3 (Pout), fan 70 %.
  await expect(page.getByRole('button', { name: 'Heart', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles(page).getByRole('button', { name: /Fan$/ })).toContainText('70%');
  expect(await writes(page)).toEqual([]);

  await page.getByRole('button', { name: 'Angry', exact: true }).click();
  await idle(page);
  expect(await writes(page)).toEqual([['faceState', '01 04 03']]);
  await tiles(page).getByRole('button', { name: /Fan$/ }).click();
  await idle(page);
  expect((await writes(page)).at(-1)).toEqual(['fanSpeed', '64']);

  await device(page).click();
  const info = page.getByRole('dialog', { name: 'KMMX V4' });
  await expect(info.getByText('A real suit over Bluetooth.', { exact: false })).toBeVisible();
  await expect(info.getByText('Simulate', { exact: true })).toHaveCount(0);

  // The suit goes out of range while the dialog is open: it closes and Device disconnected opens.
  await fakeState(page, s => s.drop());
  const lost = page.getByRole('dialog', { name: 'Device disconnected' });
  await expect(lost).toBeVisible();
  await expect(info).toBeHidden();
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Disconnected');
  await lost.getByRole('button', { name: 'Reconnect' }).click();
  await idle(page);
  // The same device again, without a second chooser.
  expect(await calls(page)).toEqual(['requestDevice', 'gatt.connect', 'gatt.connect']);
  await page.getByRole('button', { name: 'Sad', exact: true }).click();
  await idle(page);
  expect((await writes(page)).at(-1)).toEqual(['faceState', '01 05 03']);
});

test('lip sync uses the suit microphone: switch, live level, scores and a microphone fault', async ({ page }) => {
  await installFake(page);
  await page.goto('/');
  await pair(page);

  // The tile meter follows the suit's mouth opening (30 of 60 = 50 %).
  await notify(page, 'visemeStatus', status(1500, 30));
  await expect(tiles(page).getByRole('button', { name: /Lip sync$/ })).toContainText('50%');

  await tiles(page).getByRole('button', { name: /Lip sync$/ }).click();
  const lip = page.locator('#page-lip');
  await expect(lip.getByText('Live readings from the suit’s microphone')).toBeVisible();
  await notify(page, 'visemeStatus', status(2345.6, 40));
  await expect(lip.getByRole('meter', { name: 'Microphone level' })).toHaveAttribute('aria-valuenow', '2345.6');
  await notify(page, 'visemeScores', [255, 51, 0, 0, 0]);
  await expect(lip.getByRole('meter', { name: 'AH sound level' })).toHaveAttribute('aria-valuenow', '100');
  await expect(lip.getByRole('meter', { name: 'EE sound level' })).toHaveAttribute('aria-valuenow', '20');

  // Lip sync off, then on: the viseme characteristic gets 0 then 1 (the firmware then drives the mouth).
  await lip.getByRole('button', { name: 'Lip sync' }).click();
  await idle(page);
  await lip.getByRole('button', { name: 'Lip sync' }).click();
  await idle(page);
  expect((await writes(page)).slice(-2)).toEqual([['viseme', '00'], ['viseme', '01']]);

  // Tuning goes out as one viseme settings record (threshold 900 read from the suit, gain 1.5, Snappy).
  await lip.getByRole('button', { name: 'Snappy' }).click();
  await idle(page);
  expect((await writes(page)).at(-1)).toEqual(['visemeSettings', '02 00 00 61 44 00 00 c0 3f 00']);

  // The suit reports its microphone failed to start.
  await notify(page, 'visemeStatus', status(0, 0, 2));
  await expect(lip.getByText("The suit's microphone didn't start. Restart the controller to use lip sync.")).toBeVisible();
});

test('a V2 board: no fan tile, no Cooling, no face size card', async ({ page }) => {
  await installFake(page, { v2: true });
  await page.goto('/');
  await pair(page, 'KMMX V2');
  await expect(tiles(page).getByRole('button', { name: /Fan$/ })).toHaveCount(0);
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('[data-category="cooling"]')).toBeHidden();
  await page.locator('[data-category="display"]').click();
  await expect(page.locator('#page-display').getByRole('slider', { name: 'Eyes' })).toBeHidden();
  await page.locator('[data-category="motion"]').click();
  await expect(page.locator('#page-motion').getByText('Head movement readings are unavailable.')).toBeVisible();
});

test('after a reload (an automatic update), Reconnect finds the suit without the chooser', async ({ page }) => {
  // permitted: the browser remembers this origin may use the suit, as Chrome does after the first pairing.
  await installFake(page, { permitted: true });
  await page.goto('/');
  await pair(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tap to pair' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(device(page, 'KMMX')).toHaveAccessibleName('KMMX · Disconnected');
  await device(page, 'KMMX').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reconnect' }).click();
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected', { timeout: 10_000 });
  expect(await calls(page)).toEqual(['getDevices', 'gatt.connect']);
});

test('a cancelled chooser keeps the splash, with the reason', async ({ page }) => {
  await installFake(page, { cancelChooser: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('No suit chosen.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
});

test('?debug=ble logs GATT traffic; without it the console stays quiet', async ({ page }) => {
  const lines: string[] = [];
  page.on('console', message => { if (message.text().startsWith('[kmmx-ble]')) lines.push(message.text()); });
  await installFake(page);
  await page.goto('/');
  await pair(page);
  expect(lines).toEqual([]);
  await page.goto('/?debug=ble');
  await pair(page);
  await page.getByRole('button', { name: 'Angry', exact: true }).click();
  await idle(page);
  expect(lines.some(line => line.includes('requestDevice'))).toBe(true);
  expect(lines.some(line => line.includes('write faceState 01 04 03'))).toBe(true);
});

test('the demo link opens the simulator with its demo controls', async ({ page }) => {
  await installFake(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'No suit nearby? Try the demo' }).click();
  await expect(page).toHaveURL(/\?demo$/);
  await expect(page.getByRole('link', { name: 'No suit nearby? Try the demo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 12_000 });
  await device(page).click();
  await expect(page.getByRole('dialog', { name: 'KMMX V4' }).getByText('Simulate', { exact: true })).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

for (const boop of [true, false]) {
  test('Boop calibration ' + (boop ? 'keeps manual controls without polling older firmware' : 'explains missing firmware support'), async ({ page }) => {
    await installFake(page, { boop });
    await page.goto('/');
    await pair(page);
    await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('[data-category="motion"]').click();
    const motion = page.locator('#page-motion');
    await expect(motion.getByText('Boop calibration')).toBeVisible();
    if (boop) {
      await expect(motion.getByRole('button', { name: 'Capture empty' })).toBeVisible();
      await expect(motion.getByText(/Live telemetry unavailable/)).toBeVisible();
      // Pairing and opening Motion both read settings. Neither should start a polling loop.
      const reads = () => fakeState(page, s => s.reads.filter(name => name === 'boopCalibration').length);
      const before = await reads();
      await page.waitForTimeout(850);
      expect(await reads()).toBe(before);
      await expect(motion.getByLabel('Simulated distance')).toHaveCount(0);
      await expect(motion.getByRole('button', { name: /^(Live · 5 s|Curve)$/ })).toHaveCount(0);
      const release = motion.getByRole('slider', { name: 'Release', exact: true });
      await release.press('End');
      await expect(release).toHaveAttribute('aria-valuenow', '149');
      await motion.getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(motion.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    } else {
      await expect(motion.getByText(/Install firmware with VL6180X/)).toBeVisible();
    }
  });
}

test('Boop telemetry streams only in Motion without polling when packets stop', async ({ page }) => {
  await installFake(page, { boop: true, boopTelemetry: true });
  await page.goto('/');
  await pair(page);
  const listeners = () => fakeState(page, s => s.listenerCount('boopTelemetry'));
  expect(await listeners()).toBe(0);
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('[data-category="motion"]').click();
  const motion = page.locator('#page-motion');
  await expect.poll(listeners).toBe(1);
  const reads = () => fakeState(page, s => s.reads.filter(name => name === 'boopCalibration').length);
  const before = await reads();
  await page.evaluate(async () => {
    const bt = (window as unknown as FakeWindow).__fakeBt;
    for (let i = 0; i < 24; i++) {
      bt.notify('boopTelemetry', [1, 1, 90 - i, 0, 100, 3]);
      await new Promise(resolve => setTimeout(resolve, 1000 / 30));
    }
  });
  await expect(motion.getByText('67 mm', { exact: true })).toBeVisible();
  const raw = motion.getByRole('button', { name: 'Show raw distance trace' });
  await expect(raw).toHaveAttribute('aria-pressed', 'true');
  await expect(motion.getByLabel(/Last 5 seconds of adjusted signal and raw distance/)).toBeVisible();
  await expect(motion.getByText('868', { exact: true })).toBeVisible();
  expect(await reads()).toBe(before);
  await expect(motion.getByText(/Live telemetry interrupted/)).toBeVisible();
  expect(await reads()).toBe(before);
  await notify(page, 'boopTelemetry', [1, 2, 255, 7, 0, 0]);
  await expect(motion.getByText(/Range error 7/)).toBeVisible();
  await page.locator('[data-category="display"]').click();
  await expect.poll(listeners).toBe(0);
});

test('Boop auto calibration learns from raw packets only and Cancel preserves the draft', async ({ page }) => {
  await installFake(page, { boop: true, boopTelemetry: true });
  await page.goto('/');
  await pair(page);
  await page.locator('header').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('[data-category="motion"]').click();
  const motion = page.locator('#page-motion');
  await expect.poll(() => fakeState(page, s => s.listenerCount('boopTelemetry'))).toBe(1);
  await motion.getByRole('button', { name: 'Auto calibrate' }).click();
  await page.evaluate(async () => {
    const bt = (window as unknown as FakeWindow).__fakeBt;
    const feed = async (mm: number, count: number) => {
      for (let i = 0; i < count; i++) {
        bt.notify('boopTelemetry', [1, 1, mm, 0, 0, 0]);
        await new Promise(resolve => setTimeout(resolve, 33));
      }
    };
    await feed(120, 10);
    for (const distance of [42, 41, 4, 42, 43, 42]) {
      await feed(distance, 6);
      await feed(120, 8);
    }
  });
  await expect(motion.getByText('5 accepted · 1 ignored')).toBeVisible();
  await motion.getByRole('button', { name: 'Finish early' }).click();
  await expect(motion.getByText('Empty visor 120 mm · Nose touch 42 mm')).toBeVisible();
  await motion.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(motion.getByLabel('Empty visor (mm)')).toHaveValue('200');
  expect((await writes(page)).filter(([name]) => name === 'boopCalibration')).toHaveLength(0);
});
