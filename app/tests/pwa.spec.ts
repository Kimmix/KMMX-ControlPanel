import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { preparePage } from './support/page-setup';
import { serveDir, type DirServer } from './support/serve-dir';

// Milestone 5: install and update the PWA (KMMX-PWA-PLAN.md › Install and update the PWA).
// The first tests use the production preview (npm run preview); the update test builds two versions
// into one directory of its own and serves them in turn at http://localhost:4185 (Edge: 4186).

const APP_DIR = fileURLToPath(new URL('..', import.meta.url));
/** 4185 for Chromium; each other browser project names its own port (playwright.config.ts metadata), so projects can run side by side. */
const updatePort = () => (test.info().project.metadata as { updatePort?: number }).updatePort ?? 4185;
const FONTS = ['900 40px Doto', '16px "Space Grotesk"', '600 16px "Space Grotesk"', '13px "Space Mono"'];

const controlled = (page: Page) => page.waitForFunction(() => navigator.serviceWorker.controller !== null);
const build = (page: Page) => page.evaluate(() => document.documentElement.dataset.build);
const splash = (page: Page) => page.getByRole('region', { name: 'Pair with your suit' });
const device = (page: Page) => page.getByRole('button', { name: /^KMMX V4 · / });
const shownTiles = (page: Page) => page.locator('[aria-labelledby=quickTitle] > div:not([hidden])').evaluateAll(slots => slots.map(slot => (slot as HTMLElement).dataset.name));

/** Every bundled font face loads (from the cache when offline) and none failed. */
async function expectFonts(page: Page): Promise<void> {
  const status = await page.evaluate(async fonts => {
    const loaded = (await Promise.all(fonts.map(font => document.fonts.load(font)))).map(faces => faces.map(face => face.family + ':' + face.status));
    await document.fonts.ready;
    return { loaded, all: [...document.fonts].map(face => face.family + ':' + face.status) };
  }, FONTS);
  for (const faces of status.loaded) expect(faces.length).toBeGreaterThan(0);
  expect(status.loaded.flat().every(face => face.endsWith(':loaded'))).toBe(true);
  expect(status.all.filter(face => face.endsWith(':error'))).toEqual([]);
}

async function continueOffline(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(splash(page)).toHaveCount(0);
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Disconnected');
}

async function pair(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Connected' })).toBeVisible({ timeout: 8000 });
  await expect(splash(page)).toHaveCount(0, { timeout: 5000 });
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}

let errors: string[];
function watchErrors(page: Page): void {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
}
test.beforeEach(() => { errors = []; });
test.afterEach(() => { expect(errors).toEqual([]); });

test.use({ viewport: { width: 1440, height: 900 } });

test('the manifest is installable and the service worker controls the page', async ({ page, context }) => {
  watchErrors(page);
  await preparePage(page);
  await page.goto('/?demo');
  await controlled(page);

  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(href).toBe('./manifest.webmanifest');
  const response = await page.request.get(href!);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    id: '/', name: 'KMMX Control Panel', short_name: 'KMMX Panel', start_url: './', scope: './',
    display: 'standalone', theme_color: '#101014', background_color: '#101014',
  });
  const icons = manifest.icons as { src: string; sizes: string; purpose: string }[];
  expect(icons.map(icon => icon.sizes + ' ' + icon.purpose)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  // Each icon (and the apple-touch icon) loads at its stated size.
  const touch = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
  const sizes = await page.evaluate(async srcs => Promise.all(srcs.map(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image.naturalWidth + 'x' + image.naturalHeight;
  })), [...icons.map(icon => icon.src), touch!]);
  expect(sizes).toEqual(['192x192', '512x512', '512x512', '180x180']);

  // Chromium's own installability check and manifest parser.
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Edge reports "in-incognito" for Playwright's off-the-record test profile (Chromium does not); that is the
  // test browser, not the app. Real installs are checked by hand (docs/HANDOFF.md › Manual checks).
  expect(installabilityErrors.filter(error => error.errorId !== 'in-incognito')).toEqual([]);
  const parsed = await cdp.send('Page.getAppManifest', {});
  expect(parsed.errors).toEqual([]);
  expect(parsed.url).toBe('http://localhost:4183/manifest.webmanifest');

  // The worker is the app's own, scoped to the app's path, with its own cache names.
  const worker = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return { scope: registration.scope, script: registration.active?.scriptURL, caches: await caches.keys() };
  });
  expect(worker.scope).toBe('http://localhost:4183/');
  expect(worker.script).toBe('http://localhost:4183/sw.js');
  expect(worker.caches.length).toBeGreaterThan(0);
  expect(worker.caches.every(name => name.startsWith('kmmx-panel-'))).toBe(true);
});

test("the previous controller's caches are removed once this worker takes over", async ({ page }) => {
  watchErrors(page);
  await preparePage(page);
  await page.goto('/?demo');
  await controlled(page);
  await page.evaluate(async () => { await caches.open('kmmx-control-v1.0.95'); await caches.open('kmmx-runtime-v1'); });
  await page.reload();
  await expect.poll(() => page.evaluate(() => caches.keys())).not.toContainEqual(expect.stringMatching(/^kmmx-(control|runtime)-/));
  expect(await page.evaluate(() => caches.keys())).toContainEqual(expect.stringMatching(/^kmmx-panel-/));
});

test('after the first load the app starts offline, with fonts, Continue offline and pairing', async ({ page, context }) => {
  watchErrors(page);
  await preparePage(page);
  await page.goto('/?demo');
  await controlled(page);
  // Precaching finished: the worker only activates once every file is cached.
  await page.evaluate(() => navigator.serviceWorker.ready);

  await context.setOffline(true);
  const fromNetwork: string[] = [];
  page.on('response', response => { if (!response.fromServiceWorker()) fromNetwork.push(response.url()); });
  await page.reload();
  await expect(splash(page)).toBeVisible();
  await expectFonts(page);
  await continueOffline(page);

  await page.reload();
  await expect(splash(page)).toBeVisible();
  await pair(page);
  await page.getByRole('button', { name: 'Heart', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Heart', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // The maker GIF and favicons come from the cache too.
  const images = await page.evaluate(async () => Promise.all(['./images/Kimmix50x50.gif', './favicon-hidden.png'].map(async src => (await fetch(src)).status)));
  expect(images).toEqual([200, 200]);
  expect(fromNetwork.filter(url => url.startsWith('http://localhost:4183/'))).toEqual([]);
});

test.describe('automatic update', () => {
  let dir: string;
  let server: DirServer | undefined;
  test.beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'kmmx-panel-update-')); });
  test.afterAll(async () => {
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function buildInto(marker: string): void {
    // --bypass-lock: the Chromium and Edge update tests build at the same time, each into its own temp dir.
    const vite = join(APP_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    const result = spawnSync(process.execPath, [vite, 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error', '--bypass-lock'], {
      cwd: APP_DIR, env: { ...process.env, KMMX_BUILD: marker }, encoding: 'utf8',
    });
    if (result.status !== 0) throw new Error('vite build failed: ' + result.stderr + result.stdout);
  }

  async function open(context: BrowserContext, loads: number[], index: number): Promise<Page> {
    const page = await context.newPage();
    watchErrors(page);
    await preparePage(page);
    page.on('load', () => { loads[index] = (loads[index] ?? 0) + 1; });
    await page.goto(`http://localhost:${updatePort()}/?demo`);
    await controlled(page);
    return page;
  }

  test('two open windows reload once to the new build, keep preferences and start offline', async ({ context }) => {
    test.setTimeout(120_000);
    buildInto('build-A');
    server = await serveDir(dir, updatePort());
    const loads: number[] = [];
    const first = await open(context, loads, 0);
    const second = await open(context, loads, 1);
    expect(await build(first)).toBe('build-A');
    expect(await build(second)).toBe('build-A');

    // Save a preference in the first window: hide the Glitch tile.
    await continueOffline(first);
    await first.getByRole('button', { name: 'Edit', exact: true }).click();
    await first.getByRole('button', { name: 'Remove Glitch' }).click();
    await first.getByRole('button', { name: 'Done' }).click();
    const layout = await shownTiles(first);
    expect(layout).not.toContain('Glitch');

    // Version B replaces A in the same directory, served again at the same origin.
    await server.close();
    buildInto('build-B');
    server = await serveDir(dir, updatePort());
    expect(loads).toEqual([1, 1]);

    // Returning to the app checks for an update; nothing is clicked or confirmed.
    await first.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => build(first), { timeout: 30_000 }).toBe('build-B');
    await expect.poll(() => build(second), { timeout: 30_000 }).toBe('build-B');
    // Give any second reload time to happen, then check each window loaded exactly once more.
    await first.waitForTimeout(3000);
    expect(loads).toEqual([2, 2]);

    // Both windows are at the pairing splash with the saved layout.
    for (const page of [first, second]) {
      await expect(splash(page)).toBeVisible();
      await continueOffline(page);
      expect(await shownTiles(page)).toEqual(layout);
    }
    // Only build B's precache remains, and only under the app's own cache names.
    const names = await first.evaluate(() => caches.keys());
    expect(names.every(name => name.startsWith('kmmx-panel-'))).toBe(true);
    expect(names.filter(name => name.includes('precache'))).toHaveLength(1);

    // Version B starts with the server stopped.
    await server.close();
    server = undefined;
    await first.reload();
    expect(await build(first)).toBe('build-B');
    await expect(splash(first)).toBeVisible();
    await expectFonts(first);
    await pair(first);
    expect(await shownTiles(first)).toEqual(layout);
  });
});
