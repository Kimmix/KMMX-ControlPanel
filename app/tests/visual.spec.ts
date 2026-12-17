import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { MOCKUP_URL, preparePage, settle } from './support/page-setup';

// Side-by-side screenshots of the app and mockups/nothing-mockup.html under identical conditions
// (viewport, device scale factor 1, reduced motion, bundled fonts, seeded Math.random), diffed per pixel.
// Each test walks one path through both pages and shoots every view on the way, so pairing runs once.
// Images go to test-results/visual/ (gitignored): <view>-<viewport>-{app,mockup,diff}.png and .json.

const OUT = 'test-results/visual';
/** Share of differing pixels allowed per view. */
const MAX_DIFF = 0.02;
const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800 },
  { name: '390x844', width: 390, height: 844 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;
/** Both sides of every layout breakpoint (500, 760, 820, 1020 px), for the dashboard and Settings. */
const BREAKPOINTS = [499, 501, 759, 761, 819, 821, 1019, 1021].map(width => ({ name: width + 'x900', width, height: 900 }));
const SELECTED_EYE = 'Heart';

type Kind = 'app' | 'mockup';
type Viewport = { name: string; width: number; height: number };
interface Shot { view: string; png: Buffer }
/** Simulated readings drawn from Math.random or the clock are masked: the two pages draw different sequences. */
const MASKS: Record<Kind, string[]> = {
  // FPS gauge in the header; Lip sync tile reading.
  app: ['header button[aria-haspopup] > span:last-child', '[aria-labelledby=quickTitle] > div:first-child'],
  mockup: ['#device .gauge', '.slot[data-name="Lip sync"]'],
};

const device = (page: Page) => page.getByRole('button', { name: /^KMMX V4 · / });
const settingsButton = (page: Page) => page.locator('button[aria-controls="settings-page"][aria-expanded]');
const park = (page: Page) => page.mouse.move(0, 0);

async function shoot(page: Page, kind: Kind, view: string, shots: Shot[], fullPage = false): Promise<void> {
  await settle(page);
  await park(page);
  const mask = MASKS[kind].map(selector => page.locator(selector));
  shots.push({ view, png: await page.screenshot({ mask, maskColor: '#ff00ff', fullPage }) });
}

async function pair(page: Page, kind: Kind): Promise<void> {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator(kind === 'app' ? '[data-splash]' : '#splash')).toBeHidden({ timeout: 10_000 });
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
  await page.getByRole('button', { name: SELECTED_EYE, exact: true }).click();
  await page.waitForTimeout(600);
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}

async function openCategory(page: Page, id: string): Promise<void> {
  const button = page.locator(`[data-category="${id}"]`);
  // Phone detail: the list is one history step back.
  if (!(await button.isVisible())) await page.goBack();
  await button.click();
  await page.waitForTimeout(100);
}

const CATEGORY_IDS = ['display', 'lip', 'motion', 'cooling', 'device'];

/** Offline: splash, face page, device dialog, Settings list and Display. */
async function offlinePath(page: Page, kind: Kind, shots: Shot[]): Promise<void> {
  await shoot(page, kind, 'splash', shots);
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await page.getByRole('button', { name: SELECTED_EYE, exact: true }).click();
  await shoot(page, kind, 'dashboard-offline', shots, true);
  await device(page).click();
  await shoot(page, kind, 'dialog-info-offline', shots);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await settingsButton(page).click();
  await shoot(page, kind, 'settings-offline', shots, true);
}

/** Connected: face page, library, every dialog, the Settings list and all five categories. */
async function connectedPath(page: Page, kind: Kind, shots: Shot[]): Promise<void> {
  await pair(page, kind);
  await shoot(page, kind, 'dashboard', shots, true);
  await page.locator('#heading').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(300);
  await shoot(page, kind, 'library', shots);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);

  await device(page).click();
  await shoot(page, kind, 'dialog-info', shots);
  await page.getByText('Simulate', { exact: true }).click();
  await shoot(page, kind, 'dialog-simulate', shots);
  await page.getByText('Simulate', { exact: true }).click();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await shoot(page, kind, 'dialog-restart', shots);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForTimeout(300);
  // Cancel returns to the device dialog underneath.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await settingsButton(page).click();
  await shoot(page, kind, 'settings', shots, true);
  for (const id of CATEGORY_IDS) {
    await openCategory(page, id);
    await shoot(page, kind, 'settings-' + id, shots, true);
  }

  await settingsButton(page).click();
  await page.waitForTimeout(300);
  await device(page).click();
  await page.getByText('Simulate', { exact: true }).click();
  await page.getByRole('button', { name: 'Lose connection' }).click();
  await expect(page.getByRole('heading', { name: 'Device disconnected' })).toBeVisible();
  await shoot(page, kind, 'dialog-lost', shots);
}

/** Breakpoints: the connected face page and Settings (Display beside the list, or the phone list). */
async function breakpointPath(page: Page, kind: Kind, shots: Shot[]): Promise<void> {
  await pair(page, kind);
  await shoot(page, kind, 'dashboard', shots, true);
  await settingsButton(page).click();
  await shoot(page, kind, 'settings', shots, true);
}

async function capture(browser: Browser, viewport: Viewport, kind: Kind, path: typeof offlinePath): Promise<Shot[]> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark', baseURL: 'http://localhost:4183/' });
  const page = await context.newPage();
  await preparePage(page);
  await page.goto(kind === 'app' ? '/?demo' : MOCKUP_URL);
  await settle(page);
  const shots: Shot[] = [];
  await path(page, kind, shots).catch(error => { throw new Error(`${kind} at ${shots.at(-1)?.view ?? 'start'}: ${String(error)}`); });
  await context.close();
  return shots;
}

/** Pads both images to the larger size (a height difference counts as changed pixels). */
function pad(png: PNG, width: number, height: number): PNG {
  if (png.width === width && png.height === height) return png;
  const out = new PNG({ width, height });
  out.data.fill(0);
  PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
  return out;
}

function compare(id: string, appShot: Buffer, mockupShot: Buffer): number {
  const appPng = PNG.sync.read(appShot), mockupPng = PNG.sync.read(mockupShot);
  const width = Math.max(appPng.width, mockupPng.width), height = Math.max(appPng.height, mockupPng.height);
  const a = pad(appPng, width, height), m = pad(mockupPng, width, height);
  const diff = new PNG({ width, height });
  const changed = pixelmatch(a.data, m.data, diff.data, width, height, { threshold: .1 });
  const share = changed / (width * height);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${id}-app.png`, appShot);
  writeFileSync(`${OUT}/${id}-mockup.png`, mockupShot);
  writeFileSync(`${OUT}/${id}-diff.png`, PNG.sync.write(diff));
  const sizes = { app: [appPng.width, appPng.height], mockup: [mockupPng.width, mockupPng.height] };
  writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ id, changedPixels: changed, share, sizes }, null, 2));
  test.info().annotations.push({ type: 'pixel diff', description: `${id}: ${(share * 100).toFixed(3)}%` });
  console.log(`[visual] ${id}: ${(share * 100).toFixed(3)}% (${changed} px)${appPng.height !== mockupPng.height ? ` heights ${appPng.height}/${mockupPng.height}` : ''}`);
  return share;
}

async function run(browser: Browser, viewport: Viewport, path: typeof offlinePath): Promise<void> {
  const [app, mockup] = await Promise.all([capture(browser, viewport, 'app', path), capture(browser, viewport, 'mockup', path)]);
  expect(app.map(shot => shot.view)).toEqual(mockup.map(shot => shot.view));
  for (const [i, shot] of app.entries()) {
    const id = `${shot.view}-${viewport.name}`;
    const share = compare(id, shot.png, mockup[i]!.png);
    expect.soft(share, `${id} differs from the mockup by ${(share * 100).toFixed(3)}%`).toBeLessThan(MAX_DIFF);
  }
}

test.use({ deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark' });
test.describe.configure({ timeout: 120_000 });

for (const viewport of VIEWPORTS) {
  test(`offline views match the mockup at ${viewport.name}`, ({ browser }) => run(browser, viewport, offlinePath));
  test(`connected views match the mockup at ${viewport.name}`, ({ browser }) => run(browser, viewport, connectedPath));
}
for (const viewport of BREAKPOINTS) {
  test(`dashboard and Settings match the mockup at ${viewport.name}`, ({ browser }) => run(browser, viewport, breakpointPath));
}
