import { expect, test, type Page } from '@playwright/test';
import { permissionCalls, preparePage } from './support/page-setup';

// Milestone 4: saved preferences (custom palettes, quick tile layout, microphone sensitivity) survive a
// reload; the connection, expression, live levels and navigation start over at the pairing splash.

const KEY = 'kmmx-panel:prefs:v1';
const device = (page: Page) => page.getByRole('button', { name: /^KMMX V4 · / });
const settingsButton = (page: Page) => page.locator('header').getByRole('button', { name: 'Settings', exact: true });
const tiles = (page: Page) => page.getByRole('group', { name: 'Quick settings' });
const fanTile = (page: Page) => tiles(page).getByRole('button', { name: /% Fan$|^Off Fan$/ });
const shownTiles = (page: Page) => page.locator('[aria-labelledby=quickTitle] > div:not([hidden])').evaluateAll(slots => slots.map(slot => (slot as HTMLElement).dataset.name));
const historyLevel = (page: Page) => page.evaluate(() => (history.state as { kmmx?: number } | null)?.kmmx ?? 0);
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), KEY);

async function idle(page: Page): Promise<void> {
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}
async function atSplash(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Tap to pair' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
}
async function offline(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0);
}

let errors: string[];
test.beforeEach(async ({ page, context }) => {
  await context.clearPermissions();
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await preparePage(page);
});
test.afterEach(async ({ page }) => {
  expect(await permissionCalls(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test.use({ viewport: { width: 1440, height: 900 } });

test('palette, layout and sensitivity survive a reload; connection, levels and navigation reset', async ({ page }) => {
  await page.goto('/?demo');
  await atSplash(page);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 12_000 });
  await idle(page);

  // Live state that must not survive: an expression, a fan level.
  await page.getByRole('button', { name: 'Heart', exact: true }).click();
  await idle(page);
  await fanTile(page).click();
  await expect(fanTile(page)).toHaveAccessibleName('60% Fan');
  await idle(page);

  // Layout: hide Glitch, add Boop (it goes to the end).
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Glitch' }).click();
  await page.getByRole('group', { name: 'Add to quick settings' }).getByRole('button', { name: 'Boop' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  const layout = await shownTiles(page);
  expect(layout).toEqual(['Lip sync', 'Fan', 'Head', 'Boop']);

  // A custom palette from a new colour.
  await settingsButton(page).click();
  const display = page.locator('#page-display');
  await display.locator('#led').fill('#123456');
  await idle(page);
  await display.getByRole('button', { name: 'New palette from current colors' }).click();
  await expect(display.getByRole('button', { name: 'Custom 1', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Microphone sensitivity: the noise gate, committed from the keyboard.
  await page.locator('[data-category="lip"]').click();
  const lip = page.locator('#page-lip');
  await lip.getByRole('slider', { name: 'Noise gate' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(lip.getByRole('slider', { name: 'Noise gate' })).toHaveAttribute('aria-valuenow', '702');
  await idle(page);
  expect(await historyLevel(page)).toBe(1);

  const saved = JSON.parse((await stored(page))!) as Record<string, unknown>;
  expect(Object.keys(saved).sort()).toEqual(['customPalettes', 'micSensitivity', 'quickLayout', 'version']);
  expect(saved).toMatchObject({ version: 1, micSensitivity: 702, customPalettes: [{ led: '#123456' }] });

  await page.reload();

  // Back at pairing, with nothing connected and Settings closed.
  await atSplash(page);
  expect(await historyLevel(page)).toBe(0);
  await offline(page);
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Disconnected');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('#page-display')).toBeHidden();
  // Expression and live levels at the mockup defaults.
  await expect(page.getByRole('button', { name: 'Neutral', exact: true }).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Heart', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(fanTile(page)).toHaveAccessibleName('35% Fan');
  // Restored: layout, palette, sensitivity.
  expect(await shownTiles(page)).toEqual(layout);
  await settingsButton(page).click();
  await expect(display.getByRole('button', { name: 'Custom 1', exact: true })).toBeVisible();
  await expect(display.getByRole('button', { name: 'Custom 1', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(display.locator('#led')).toHaveValue('#ff446c');
  await page.locator('[data-category="lip"]').click();
  await expect(lip.getByRole('slider', { name: 'Noise gate' })).toHaveAttribute('aria-valuenow', '702');

  // Back leaves Settings for the face page.
  await page.goBack();
  await expect(page.locator('main')).toBeVisible();
});

test('a corrupted stored value gives a clean start and is replaced', async ({ page }) => {
  await page.addInitScript(key => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(key, '{"version":1,"quickLayout":');
      sessionStorage.setItem('seeded', '1');
    }
  }, KEY);
  await page.goto('/?demo');
  await atSplash(page);
  await offline(page);
  expect(await shownTiles(page)).toEqual(['Lip sync', 'Fan', 'Glitch', 'Head']);
  const saved = JSON.parse((await stored(page))!) as Record<string, unknown>;
  expect(saved).toMatchObject({ version: 1, customPalettes: [], micSensitivity: 700 });
});

test('invalid fields fall back alone', async ({ page }) => {
  await page.addInitScript(key => {
    localStorage.setItem(key, JSON.stringify({
      version: 1,
      quickLayout: { order: ['Fan', 'Lip sync', 'Glitch', 'Head', 'Boop', 'Gestures', 'Blink', 'Hearts', 'Brightness'], hidden: ['Nope'] },
      customPalettes: [{ led: '#123456', led2: '#111111', cheekColor: '#222222', sparkle: '#333333' }],
      micSensitivity: 99999,
    }));
  }, KEY);
  await page.goto('/?demo');
  await offline(page);
  expect(await shownTiles(page)).toEqual(['Fan', 'Lip sync', 'Glitch', 'Head']);
  await settingsButton(page).click();
  await expect(page.locator('#page-display').getByRole('button', { name: 'Custom 1', exact: true })).toBeVisible();
  await page.locator('[data-category="lip"]').click();
  await expect(page.locator('#page-lip').getByRole('slider', { name: 'Noise gate' })).toHaveAttribute('aria-valuenow', '700');
});

test('blocked storage: the app starts with defaults and keeps changes in memory', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await page.goto('/?demo');
  await atSplash(page);
  await offline(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Glitch' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  expect(await shownTiles(page)).toEqual(['Lip sync', 'Fan', 'Head']);
});
