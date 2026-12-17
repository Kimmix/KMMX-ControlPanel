import { defineConfig, devices } from '@playwright/test';

const APP_URL = 'http://localhost:4183/';
/** The repository root, served read-only for the mockup reference (tests/support/static-server.mjs). */
const REFERENCE_URL = 'http://localhost:4184/';

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: APP_URL },
  timeout: 60_000,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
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
