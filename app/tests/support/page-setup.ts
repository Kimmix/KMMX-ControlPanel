import type { Page } from '@playwright/test';

export const MOCKUP_URL = 'http://localhost:4184/mockups/nothing-mockup.html';
/** The wall-clock time every test page sees (Date.now / new Date); timers keep running. */
export const FROZEN_TIME = new Date('2026-12-17T12:00:00Z');

/**
 * Test-only: freeze the wall clock (Date) with Playwright's clock, replace Math.random with a seeded
 * generator so splash seeds, sparkle masks and shuffles repeat, and record any call that would need a
 * hardware permission. Nothing here ships in the app: it is injected into the page by Playwright.
 * Simulated timers (pairing steps, writes, telemetry) still run at normal speed; Vitest checks their
 * timing with fake timers.
 */
export async function preparePage(page: Page): Promise<void> {
  await page.clock.setFixedTime(FROZEN_TIME);
  await page.addInitScript(() => {
    let seed = 0x2f6b1d;
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const calls: string[] = [];
    (window as unknown as { __permissionCalls: string[] }).__permissionCalls = calls;
    const watch = (target: object | undefined, name: string, label: string) => {
      if (!target || !(name in target)) return;
      const record = target as Record<string, unknown>;
      const original = record[name];
      if (typeof original !== 'function') return;
      record[name] = function (this: unknown, ...args: unknown[]) { calls.push(label); return original.apply(this, args); };
    };
    const nav = navigator as unknown as { bluetooth?: object; mediaDevices?: object; permissions?: object; geolocation?: object };
    watch(nav.bluetooth, 'requestDevice', 'bluetooth.requestDevice');
    watch(nav.bluetooth, 'getDevices', 'bluetooth.getDevices');
    watch(nav.mediaDevices, 'getUserMedia', 'mediaDevices.getUserMedia');
    watch(nav.permissions, 'query', 'permissions.query');
    watch(nav.geolocation, 'getCurrentPosition', 'geolocation.getCurrentPosition');
  });
  page.on('dialog', dialog => { throw new Error('Unexpected dialog: ' + dialog.message()); });
}

export function permissionCalls(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __permissionCalls: string[] }).__permissionCalls);
}

/** Wait until the three bundled fonts have loaded and the canvases have had a frame or two. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(['900 40px Doto', '16px "Space Grotesk"', '600 16px "Space Grotesk"', '13px "Space Mono"'].map(font => document.fonts.load(font)));
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForTimeout(250);
}
