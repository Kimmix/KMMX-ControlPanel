import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { permissionCalls, preparePage } from './support/page-setup';

// Milestone 6: Android Chrome EMULATION (Playwright's Pixel 7 profile: Android user agent, touch,
// isMobile, device scale factor 2.625) at the 360×800 and 390×844 reference sizes. Runs only in the
// android-emulation-* projects. This is Chromium pretending to be a phone, not a real device:
// real-phone results are recorded separately in docs/HANDOFF.md.

const device = (page: Page) => page.getByRole('button', { name: /^KMMX V4 · / });
const settingsButton = (page: Page) => page.locator('header').getByRole('button', { name: 'Settings', exact: true });
const category = (page: Page, id: string) => page.locator(`[data-category="${id}"]`);
const panel = (page: Page, id: string) => page.locator('#page-' + id);
const historyLevel = (page: Page) => page.evaluate(() => (history.state as { kmmx?: number } | null)?.kmmx ?? 0);
const center = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

async function connect(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Connect', exact: true }).tap();
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 12_000 });
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}
async function offline(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue offline' }).tap();
  await expect(page.locator('[data-splash]')).toHaveCount(0);
}
async function idle(page: Page): Promise<void> {
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}

/** A one-finger drag through CDP touch events (pointerType "touch"). */
async function touchDrag(cdp: CDPSession, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let step = 1; step <= 8; step++) {
    const point = { x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

let errors: string[];
test.beforeEach(async ({ page, context }) => {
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

test('emulated phone: touch profile, no sideways scroll, three-column library', async ({ page }) => {
  const env = await page.evaluate(() => ({
    touch: navigator.maxTouchPoints, coarse: matchMedia('(pointer: coarse)').matches,
    android: /Android/.test(navigator.userAgent), width: innerWidth,
  }));
  expect(env.touch).toBeGreaterThan(0);
  expect(env.coarse).toBe(true);
  expect(env.android).toBe(true);
  expect(env.width).toBeLessThanOrEqual(390);

  await offline(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  const heart = page.getByRole('button', { name: 'Heart', exact: true });
  await heart.tap();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  // ≤500 px: the library grid has three columns.
  const columns = await heart.evaluate(el => getComputedStyle(el.parentElement!).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(3);
  // pointer:coarse gives small buttons a tap area of about 44 px.
  const edit = (await page.getByRole('button', { name: 'Edit', exact: true }).boundingBox())!;
  expect(Math.max(edit.width, edit.height)).toBeGreaterThanOrEqual(40);

  await settingsButton(page).tap();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('emulated phone: touch drag on the Eye/Mouth pill', async ({ page, context }) => {
  await offline(page);
  const cdp = await context.newCDPSession(page);
  const modes = page.getByRole('group', { name: 'Expression type' });
  await modes.scrollIntoViewIfNeeded();
  const eye = center((await modes.getByRole('button', { name: 'Eye' }).boundingBox())!);
  const mouth = center((await modes.getByRole('button', { name: 'Mouth' }).boundingBox())!);
  await touchDrag(cdp, eye, mouth);
  await expect(modes.getByRole('button', { name: 'Mouth' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Wah', exact: true })).toBeVisible();
  await touchDrag(cdp, mouth, eye);
  await expect(modes.getByRole('button', { name: 'Eye' })).toHaveAttribute('aria-pressed', 'true');
});

test('emulated phone: Settings list, category and browser Back', async ({ page }) => {
  await offline(page);
  await settingsButton(page).tap();
  await expect(page.locator('main')).toBeHidden();
  expect(await historyLevel(page)).toBe(1);
  await category(page, 'lip').tap();
  await expect(panel(page, 'lip')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeVisible();
  expect(await historyLevel(page)).toBe(2);
  await page.goBack();
  await expect(category(page, 'lip')).toBeVisible();
  await page.goBack();
  await expect(page.locator('main')).toBeVisible();
  expect(await historyLevel(page)).toBe(0);
});

test('emulated phone: touch drag on the noise gate and a touch scroll', async ({ page, context }) => {
  await connect(page);
  await settingsButton(page).tap();
  await category(page, 'lip').tap();
  const lip = panel(page, 'lip');
  const cdp = await context.newCDPSession(page);
  const history = lip.getByRole('img', { name: 'Microphone history and noise gate activity' });
  await history.scrollIntoViewIfNeeded();
  const box = (await history.boundingBox())!;
  await touchDrag(cdp, { x: box.x + box.width / 2, y: box.y + box.height * .8 }, { x: box.x + box.width / 2, y: box.y + box.height * .4 });
  await expect(lip.getByRole('slider', { name: 'Noise gate' })).not.toHaveAttribute('aria-valuenow', '700');
  await idle(page);

  // Back on the face page, a one-finger swipe scrolls it and the header condenses.
  await page.goBack();
  await page.goBack();
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const x = (page.viewportSize()?.width ?? 360) / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 700 }] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 700 - step * 40 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await expect(page.locator('header')).toHaveClass(/condensed/);
});

test('emulated phone: a swipe that starts on a slider scrolls; a sideways drag or a tap sets it', async ({ page, context }) => {
  await offline(page);
  await settingsButton(page).tap();
  await category(page, 'display').tap();
  const cdp = await context.newCDPSession(page);
  const slider = panel(page, 'display').locator('input[type=range]').first();
  await page.evaluate(() => window.scrollTo(0, 0));
  const start = await slider.inputValue();
  let box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * .3, y }] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * .3, y: y - step * 25 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  expect(await slider.inputValue()).toBe(start);

  await page.evaluate(() => window.scrollTo(0, 0));
  box = (await slider.boundingBox())!;
  await touchDrag(cdp, { x: box.x + box.width * .9, y }, { x: box.x + box.width * .2, y });
  await expect.poll(() => slider.inputValue().then(Number)).toBeLessThan(+start);
  await slider.tap({ position: { x: box.width - 2, y: box.height / 2 } });
  await expect.poll(() => slider.inputValue().then(Number)).toBeGreaterThan(+(await slider.getAttribute('max'))! * .95);
});
