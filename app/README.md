# KMMX Control Panel app (preview)

Preact + TypeScript + Tailwind rebuild of [`mockups/nothing-mockup.html`](../mockups/nothing-mockup.html), following [`KMMX-PWA-PLAN.md`](../KMMX-PWA-PLAN.md). It runs locally only: the GitHub Pages workflow leaves `app/` out of the deployed site. The root controller (`../index.html`, `../src`, `../sw.js`) is unchanged.

The mockup's screens, ranges, timings, breakpoints and assets are recorded in [`docs/REFERENCE.md`](docs/REFERENCE.md).

Setup, test evidence, the acceptance checklist, known differences, how to add a control or a BLE adapter, and the manual install/phone/update checks are in [`docs/HANDOFF.md`](docs/HANDOFF.md).

## Setup (Windows 11)

Requires Node.js 24 or later and npm (tested with Node 26.14, npm 11.21).

```powershell
cd app
npm ci
npx playwright install chromium   # once, for npm run test:e2e
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server at http://localhost:5183, also on the LAN (`http://<PC-IP>:5183`) |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (flat config, typescript-eslint) |
| `npm test` | Vitest unit tests (`src/**/*.test.ts(x)`) |
| `npm run build` | Type check, then static build to `dist/` |
| `npm run preview` | Serve `dist/` at http://localhost:4183 |
| `npm run test:e2e` | Build, start the preview, run the Playwright projects in `tests/` (Chromium, installed Edge, Android Chrome emulation at 360×800 and 390×844; see HANDOFF.md). Also serves the repository root on port 4184 so the mockup can be screenshotted next to the app; comparison images land in `test-results/visual/` |

Both ports are fixed (`strictPort`); stop whatever holds them if a server refuses to start. The update test in `tests/pwa.spec.ts` also serves its own builds on port 4185 (4186 for the Edge project). The build uses a relative base, so `dist/` works from any path.

## Structure

| Folder | Owns |
| --- | --- |
| `src/app.tsx` | Composes the features; splash, panel boot, body state classes, history and Settings transitions |
| `src/components/ui/` | Shared controls: dot icons, wordmark, sliding toggle, switch track, option button, dialog, notice |
| `src/components/layout/` | Header, page column, face-page grid, imprint |
| `src/features/<name>/` | Feature components with their scoped CSS modules (pairing, dashboard, preview, library, connection dialogs, settings) |
| `src/device/` | `types.ts` (commands and events) and `simulator.ts` (pairing timers, telemetry, capabilities, write results) |
| `src/state/` | Session signals and actions (`createSession(device)`; views call these, never the device), navigation and history levels (`navigation.ts`), quick-tile layout, custom palettes and microphone sensitivity (`preferences.ts`), their saved copy (`storage.ts`), lip-sync scoring (`lipSync.ts`) |
| `src/styles/` | Tokens, fonts, global base rules and shared animations |
| `src/assets/` | Face artwork, dot icons and wordmark bitmaps (extracted from the mockup) |
| `public/fonts/` | Doto, Space Grotesk and Space Mono with their OFL licences |
| `public/icons/` | Install icons (192, 512, maskable 512, apple-touch 180), rendered from `public/favicon.png` by `node scripts/make-icons.mjs` |
| `src/pwa.ts` | Service worker registration and automatic update |

`src/main.tsx` creates the simulator and injects it into the session at startup.

## Saved preferences

`src/state/storage.ts` keeps one localStorage entry, `kmmx-panel:prefs:v1` (`{ version: 1, quickLayout: { order, hidden }, customPalettes, micSensitivity }`). Only these are saved: the quick-tile order and hidden tiles, up to 8 custom palettes (`#rrggbb` for led, led2, cheekColor, sparkle) and the microphone sensitivity (the Lip sync noise gate, integer 50–10000). Each field is validated on load and falls back to its default on its own; malformed JSON, another version or unavailable storage give the defaults, and a failed write keeps the in-memory values. Changes are written as they are committed (a noise gate drag only on release). Connection, expression, device levels, readings, timers and navigation are never saved: every launch starts at the pairing splash with the mockup defaults, and history entries from an earlier launch never reopen Settings.

## Install, offline and updates

`vite-plugin-pwa` (generateSW) writes `manifest.webmanifest` and `sw.js` into `dist/`. The dev server has no service worker; use `npm run build` and `npm run preview` to try the PWA.

- **Manifest:** id `./kmmx-panel`, standalone, theme and background `#101014`, start URL and scope `./` (the app's own folder).
- **Offline:** the worker precaches everything startup needs (HTML, JS, CSS, the three fonts, icons, favicons and the maker GIF; not the licence texts), so after one successful load the app opens with no server.
- **Caches:** named `kmmx-panel-precache-v2-…`; only this app's older precaches are removed. The root controller's `sw.js` and its `kmmx-control-*` caches are never touched.
- **Updates:** `src/pwa.ts` checks for a new worker on launch and whenever the app becomes visible or focused. A new worker skips waiting and claims every window; each open window then reloads once, without a prompt (an unsaved session is lost; saved preferences stay). The reloaded page is already controlled by the new worker, so it cannot reload again. The demo "Offer an update" button is unrelated and only shows the mockup's refresh notice.
- **Build marker:** `<html data-build>` shows `KMMX_BUILD` (or the build time); the update test builds A and B into one folder and checks two windows move from A to B.

To test an update by hand: `npm run build && npm run preview`, open http://localhost:4183 in two windows, then stop the preview, run `npm run build && npm run preview` again and switch back to a window. Both reload to the new build.
