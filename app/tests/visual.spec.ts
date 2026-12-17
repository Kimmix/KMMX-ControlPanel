import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { MOCKUP_URL, preparePage, settle } from './support/page-setup';

// Side-by-side screenshots of the app and mockups/nothing-mockup.html under identical conditions
// (viewport, device scale factor 1, reduced motion, bundled fonts, seeded Math.random), diffed per pixel.
// Images go to test-results/visual/ (gitignored): <view>-app.png, <view>-mockup.png, <view>-diff.png.

const OUT = 'test-results/visual';
/** Share of differing pixels allowed per view. */
const MAX_DIFF = 0.02;
const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;
const SELECTED_EYE = 'Heart';

type Kind = 'app' | 'mockup';
type Step = (page: Page, kind: Kind) => Promise<void>;
const splash: Step = async () => {};
const dashboard: Step = async page => {
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await page.getByRole('button', { name: SELECTED_EYE, exact: true }).click();
  // Park the pointer away from controls so no hover state differs.
  await page.mouse.move(0, 0);
};
const paired: Step = async (page, kind) => {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator(kind === 'app' ? '[data-splash]' : '#splash')).toBeHidden({ timeout: 10_000 });
  // Settings read (700 ms) done, then the write's busy time (450 ms) after the selection.
  await expect(page.getByRole('button', { name: 'KMMX V4 · Connected' })).toBeVisible();
  await page.getByRole('button', { name: SELECTED_EYE, exact: true }).click();
  await page.waitForTimeout(600);
  await expect(page.getByRole('button', { name: 'KMMX V4 · Connected' })).toBeVisible();
  await page.mouse.move(0, 0);
};
const VIEWS: [string, Step][] = [['splash', splash], ['dashboard', dashboard], ['paired', paired]];
/** Simulated readings drawn from Math.random (FPS gauge, lip meter) are masked: the two pages draw different sequences. */
const MASKS: Record<Kind, string[]> = {
  app: ['header button[aria-haspopup] > span:last-child', '[aria-labelledby=quickTitle] > div:first-child'],
  mockup: ['#device .gauge', '.slot[data-name="Lip sync"]'],
};

test.use({ deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark' });

for (const viewport of VIEWPORTS) {
  for (const [view, step] of VIEWS) {
    test(`${view} matches the mockup at ${viewport.name}`, async ({ browser }) => {
      const shots: Record<'app' | 'mockup', Buffer> = { app: Buffer.alloc(0), mockup: Buffer.alloc(0) };
      for (const [kind, url] of [['app', '/'], ['mockup', MOCKUP_URL]] as const) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark', baseURL: 'http://localhost:4183/' });
        const page = await context.newPage();
        await preparePage(page);
        await page.goto(url);
        await settle(page);
        await step(page, kind);
        await settle(page);
        const mask = view === 'paired' ? MASKS[kind].map(selector => page.locator(selector)) : [];
        shots[kind] = await page.screenshot({ mask, maskColor: '#ff00ff' });
        await context.close();
      }
      const app = PNG.sync.read(shots.app), mockup = PNG.sync.read(shots.mockup);
      const { width, height } = app;
      const diff = new PNG({ width, height });
      const changed = pixelmatch(app.data, mockup.data, diff.data, width, height, { threshold: .1 });
      const share = changed / (width * height);
      const id = `${view}-${viewport.name}`;
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/${id}-app.png`, shots.app);
      writeFileSync(`${OUT}/${id}-mockup.png`, shots.mockup);
      writeFileSync(`${OUT}/${id}-diff.png`, PNG.sync.write(diff));
      writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ id, changedPixels: changed, share }, null, 2));
      test.info().annotations.push({ type: 'pixel diff', description: `${id}: ${(share * 100).toFixed(3)}%` });
      console.log(`[visual] ${id}: ${(share * 100).toFixed(3)}% of pixels differ (${changed} px)`);
      expect(share, `${id} differs from the mockup by ${(share * 100).toFixed(3)}%`).toBeLessThan(MAX_DIFF);
    });
  }
}
