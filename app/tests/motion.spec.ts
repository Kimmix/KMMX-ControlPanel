import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { preparePage } from './support/page-setup';

// Milestone 6: motion at normal speed (no reduced motion), checked separately from the pixel comparisons.
// A short scripted walk takes a few screenshots and records timings into test-results/motion/ as notes.
// There is no pixel gate: the assertions only check that things move and finish within loose bounds.

const OUT = 'test-results/motion';
const notes: Record<string, unknown> = {};

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', deviceScaleFactor: 1 });
test.describe.configure({ mode: 'serial' });

const canvasImage = (page: Page, selector: string) => page.evaluate(s => document.querySelector<HTMLCanvasElement>(s)?.toDataURL() ?? '', selector);
async function snap(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/notes.json`, JSON.stringify(notes, null, 2));
  console.log('[motion] ' + JSON.stringify(notes));
});

test('splash: idle breath, pairing run and handoff at normal speed', async ({ page }) => {
  await preparePage(page);
  await page.goto('/?demo');
  const field = '[data-splash] canvas';
  await expect(page.locator(field)).toBeVisible();
  const idleA = await canvasImage(page, field);
  await page.waitForTimeout(400);
  const idleB = await canvasImage(page, field);
  notes.splashIdleAnimates = idleA !== idleB;
  expect(idleA).not.toBe(idleB);
  await snap(page, '01-splash-idle');

  const start = Date.now();
  // Date is frozen by preparePage; use the page's monotonic clock for durations.
  const t0 = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.waitForTimeout(800);
  await snap(page, '02-splash-searching');
  await expect(page.getByRole('heading', { name: 'Connected' })).toBeVisible({ timeout: 8000 });
  const tConnected = await page.evaluate(() => performance.now());
  await snap(page, '03-splash-connected');
  await page.waitForTimeout(600);
  await snap(page, '04-splash-handoff');
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 5000 });
  const tGone = await page.evaluate(() => performance.now());
  notes.connectToConnectedMs = Math.round(tConnected - t0);
  notes.connectToSplashGoneMs = Math.round(tGone - t0);
  notes.wallClockMs = Date.now() - start;
  // Reference: 100 % at 4700 ms, splash hidden 1600 ms later (6300 ms). Loose bounds only.
  expect(tConnected - t0).toBeGreaterThan(4000);
  expect(tGone - t0).toBeGreaterThan(5800);
  expect(tGone - t0).toBeLessThan(9000);
  await snap(page, '05-face-after-boot');

  // Panel boot animations ran on the face page.
  notes.faceAnimationsAfterBoot = await page.evaluate(() => document.getAnimations().length);
});

test('Settings dissolve and the logo pulse run at normal speed', async ({ page }) => {
  await preparePage(page);
  await page.goto('/?demo');
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0);
  await page.waitForTimeout(1600);
  const running = await page.evaluate(() => document.getAnimations().map(a => (a as CSSAnimation).animationName ?? a.constructor.name));
  notes.runningAnimationsOffline = [...new Set(running)];

  const settings = page.locator('header').getByRole('button', { name: 'Settings', exact: true });
  const t0 = await page.evaluate(() => performance.now());
  await settings.click();
  await page.waitForTimeout(60);
  await snap(page, '06-settings-dissolving');
  await expect(page.locator('main')).toBeHidden();
  await page.waitForTimeout(300);
  await snap(page, '07-settings-list');
  notes.settingsOpenMs = Math.round(await page.evaluate(() => performance.now()) - t0);

  // The face preview keeps redrawing under an animated effect only; Gradient (default) holds still.
  await page.goBack();
  await expect(page.locator('main')).toBeVisible();
  const face = 'main canvas';
  const a = await canvasImage(page, face);
  await page.waitForTimeout(300);
  notes.gradientFaceStill = a === await canvasImage(page, face);
});
