# KMMX Control Panel app (preview)

Preact + TypeScript + Tailwind rebuild of [`mockups/nothing-mockup.html`](../mockups/nothing-mockup.html), following [`KMMX-PWA-PLAN.md`](../KMMX-PWA-PLAN.md). It controls a real KMMX suit over Web Bluetooth and keeps the mockup's simulator as a demo mode. Since 2.0 it is the deployed site: the GitHub Pages workflow builds `app/` and publishes `app/dist` (plus `CNAME`) at the site root. The previous plain-JS controller was removed from the repo; it is available at git tag `1.0`.

The mockup's screens, ranges, timings, breakpoints and assets are recorded in [`docs/REFERENCE.md`](docs/REFERENCE.md).

Setup, test evidence, the acceptance checklist, known differences, how to add a control, the Web Bluetooth wiring and the manual install/phone/update checks are in [`docs/HANDOFF.md`](docs/HANDOFF.md). Testing with a real suit: [`docs/HARDWARE-TEST.md`](docs/HARDWARE-TEST.md).

## Real suit or demo

- **Real suit (default):** in Chrome or Edge on `localhost` or `https://`, **Connect** opens the browser's device chooser and pairs with the suit (`KMMX-Fursuit`). Values are read from the suit; every change is written to it. Lip sync uses the suit's own microphone (the browser microphone is never used).
- **Demo:** add `?demo` to the address (or use **No suit nearby? Try the demo** on the splash). Browsers without Web Bluetooth (Firefox, Safari, or the dev server's LAN `http://` address, which is not a secure origin) always open in demo mode. The demo is the mockup's simulator, with its Simulate controls.
- **Debug log:** `?debug=ble` (or `localStorage.setItem('kmmx-panel:debug', 'ble')`) prints `[kmmx-ble]` lines for every Bluetooth step.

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
| `npm run dev` | Dev server at http://localhost:5183, also on the LAN (`http://<PC-IP>:5183`, demo mode only: not a secure origin) |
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
| `src/device/` | `types.ts` (commands and events), `bluetooth.ts` (Web Bluetooth adapter), `protocol.ts` and `settingsCodec.ts` (KMMX GATT bytes), `simulator.ts` (demo mode), `select.ts` (which one), `debug.ts` (`?debug=ble`) |
| `src/state/` | Session signals and actions (`createSession(device)`; views call these, never the device), navigation and history levels (`navigation.ts`), quick-tile layout, custom palettes and microphone sensitivity (`preferences.ts`), their saved copy (`storage.ts`), lip-sync scoring (`lipSync.ts`) |
| `src/styles/` | Tokens, fonts, global base rules and shared animations |
| `src/assets/` | Face artwork, dot icons and wordmark bitmaps (extracted from the mockup) |
| `public/fonts/` | Doto, Space Grotesk and Space Mono with their OFL licences |
| `public/icons/` | Install icons (192, 512, maskable 512, apple-touch 180), rendered from `public/favicon.png` by `node scripts/make-icons.mjs` |
| `src/pwa.ts` | Service worker registration and automatic update |

`src/main.tsx` picks the device (`src/device/select.ts`: the Web Bluetooth adapter, or the simulator in demo mode) and injects it into the session at startup.

## Saved preferences

`src/state/storage.ts` keeps one localStorage entry, `kmmx-panel:prefs:v1` (`{ version: 1, quickLayout: { order, hidden }, customPalettes, micSensitivity }`). Only these are saved: the quick-tile order and hidden tiles, up to 8 custom palettes (`#rrggbb` for led, led2, cheekColor, sparkle) and the microphone sensitivity (the Lip sync noise gate, integer 50–10000). Each field is validated on load and falls back to its default on its own; malformed JSON, another version or unavailable storage give the defaults, and a failed write keeps the in-memory values. Changes are written as they are committed (a noise gate drag only on release). Connection, expression, device levels, readings, timers and navigation are never saved: every launch starts at the pairing splash with the mockup defaults, and history entries from an earlier launch never reopen Settings.

## Install, offline and updates

`vite-plugin-pwa` (generateSW) writes `manifest.webmanifest` and `sw.js` into `dist/`. The dev server has no service worker; use `npm run build` and `npm run preview` to try the PWA.

- **Manifest:** id `/` (the previous controller's identity, so its installs update in place), standalone, theme and background `#101014`, start URL and scope `./`.
- **Offline:** the worker precaches everything startup needs (HTML, JS, CSS, the three fonts, icons, favicons and the maker GIF; not the licence texts), so after one successful load the app opens with no server.
- **Caches:** named `kmmx-panel-precache-v2-…`; this app's older precaches are removed. On the live site this worker replaces the previous controller's `/sw.js`, and the app deletes that controller's leftover `kmmx-control-*` and `kmmx-runtime-*` caches.
- **Updates:** `src/pwa.ts` checks for a new worker on launch and whenever the app becomes visible or focused. A new worker skips waiting and claims every window; each open window then reloads once, without a prompt (an unsaved session is lost and a live Bluetooth link drops; saved preferences stay; reconnect from the splash's Connect, or Continue offline › device button › Reconnect, which needs no chooser). The reloaded page is already controlled by the new worker, so it cannot reload again. The demo "Offer an update" button is unrelated and only shows the mockup's refresh notice.
- **Build marker:** `<html data-build>` shows `KMMX_BUILD` (or the build time); the update test builds A and B into one folder and checks two windows move from A to B.

To test an update by hand: `npm run build && npm run preview`, open http://localhost:4183 in two windows, then stop the preview, run `npm run build && npm run preview` again and switch back to a window. Both reload to the new build.
