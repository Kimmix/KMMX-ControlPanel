import { defineConfig, devices } from '@playwright/test';

const APP_URL = 'http://localhost:4183/';
/** The repository root, served read-only for the mockup reference (tests/support/static-server.mjs). */
const REFERENCE_URL = 'http://localhost:4184/';

/** Specs for the Android emulation projects only. */
const MOBILE = /mobile\.spec\.ts$/;
/** Functional specs that also run in Edge: flows, features (incl. keyboard and touch), persistence, PWA. */
const EDGE = /(smoke|flows|features|persistence|pwa|hardware)\.spec\.ts$/;
/** Android Chrome emulation: Playwright's Pixel 7 profile (Android UA, touch, isMobile) at the phone reference sizes. */
const pixel7 = (width: number, height: number) => ({ ...devices['Pixel 7'], viewport: { width, height }, screen: { width, height } });

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: APP_URL },
  timeout: 60_000,
  projects: [
    // Desktop Chrome (bundled Chromium): every spec, including the pixel comparisons and the motion notes.
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: MOBILE, metadata: { updatePort: 4185 } },
    // Desktop Edge (installed Microsoft Edge, channel msedge). Pixel comparisons and motion notes stay Chromium-only.
    { name: 'msedge', use: { ...devices['Desktop Edge'], channel: 'msedge' }, testMatch: EDGE, metadata: { updatePort: 4186 } },
    // EMULATION, not a real phone: flows and touch checks with an Android Chrome profile.
    { name: 'android-emulation-360x800', use: pixel7(360, 800), testMatch: [/flows\.spec\.ts$/, MOBILE] },
    { name: 'android-emulation-390x844', use: pixel7(390, 844), testMatch: [/flows\.spec\.ts$/, MOBILE] },
  ],
  webServer: [
    {
      command: 'npm run build && npm run preview',
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'node tests/support/static-server.mjs 4184',
      url: REFERENCE_URL + 'mockups/nothing-mockup.html',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
