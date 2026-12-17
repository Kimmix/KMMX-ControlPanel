import { expect, test, type Page } from '@playwright/test';
import { FROZEN_TIME, permissionCalls, preparePage } from './support/page-setup';

// Milestone 2: both entry paths reach the face page with no permission prompt, and a library
// selection reaches the face preview (offline: locally only; paired: with a simulated write).

const faceImage = (page: Page) => page.evaluate(() => document.querySelector<HTMLCanvasElement>('main canvas')?.toDataURL() ?? '');

let errors: string[];
test.beforeEach(async ({ page, context }) => {
  // No permissions granted: anything that asked would be denied or prompt.
  await context.clearPermissions();
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await preparePage(page);
  await page.goto('/?demo');
});
test.afterEach(async ({ page }) => {
  expect(await permissionCalls(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('tests run with a frozen wall clock and seeded randomness', async ({ page }) => {
  const sample = () => page.evaluate(() => ({ now: Date.now(), date: new Date().toISOString() }));
  const first = await sample();
  await page.waitForTimeout(300);
  expect(await sample()).toEqual(first);
  expect(first.date).toBe(FROZEN_TIME.toISOString());
  // The seeded generator restarts on every load, so a reload repeats the same sequence.
  const draw = () => page.evaluate(() => [Math.random(), Math.random(), Math.random()]);
  await page.reload();
  const a = await draw();
  await page.reload();
  expect(await draw()).toEqual(a);
});

test('Continue offline, then choose an eye', async ({ page }) => {
  const splash = page.getByRole('region', { name: 'Pair with your suit' });
  await expect(page.getByRole('heading', { name: 'Tap to pair' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(splash).toHaveCount(0);
  await expect(page.locator('main')).toBeFocused();

  const device = page.getByRole('button', { name: /^KMMX V4 · / });
  await expect(device).toHaveAccessibleName('KMMX V4 · Disconnected');
  const before = await faceImage(page);
  const heart = page.getByRole('button', { name: 'Heart', exact: true });
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Neutral', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[aria-live=polite]').first()).toContainText('Heart');
  await expect.poll(() => faceImage(page)).not.toBe(before);
  // Offline: no write, so the status never shows an update.
  await expect(device).toHaveAccessibleName('KMMX V4 · Disconnected');
});

test('Simulated pairing, then choose an eye', async ({ page }) => {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Searching' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pairing…' })).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Connected' })).toBeVisible({ timeout: 8000 });
  await expect(page.getByRole('region', { name: 'Pair with your suit' })).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('main')).toBeFocused();

  const device = page.getByRole('button', { name: /^KMMX V4 · / });
  await expect(device).toHaveAccessibleName('KMMX V4 · Connected');
  const before = await faceImage(page);
  const heart = page.getByRole('button', { name: 'Heart', exact: true });
  await heart.click();
  await expect(device).toHaveAccessibleName('KMMX V4 · Updating settings…');
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => faceImage(page)).not.toBe(before);
  await expect(device).toHaveAccessibleName('KMMX V4 · Connected');
});

test('Mouths follow the lip sync switch', async ({ page }) => {
  await page.getByRole('button', { name: 'Continue offline' }).click();
  const modes = page.getByRole('group', { name: 'Expression type' });
  await modes.getByRole('button', { name: 'Eye' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(modes.getByRole('button', { name: 'Mouth' })).toHaveAttribute('aria-pressed', 'true');
  const wah = page.getByRole('button', { name: 'Wah', exact: true });
  await expect(wah).toBeDisabled();
  await page.getByRole('button', { name: /^Lip sync Your voice/ }).click();
  await wah.click();
  await expect(wah).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[aria-live=polite]').first()).toContainText('Wah');
});
