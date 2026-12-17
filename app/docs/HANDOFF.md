# Handoff: KMMX Control Panel PWA (first release, simulated devices)

Milestone 6 of [`KMMX-PWA-PLAN.md`](../../KMMX-PWA-PLAN.md). Branch `pwa-app`, commits M1 `aebad79`, M2 `9d35867`, M3 `e88bcce` / `d7f1339` / `08ca69a`, M4 `793cbe7`, M5 `4cb6b11`, M6 (this document). Mockup spec: [`REFERENCE.md`](REFERENCE.md). Everyday usage: [`../README.md`](../README.md).

Evidence below was produced on Windows 11 Pro (10.0.26300), Node 26.14.0, npm 11.21.3, Playwright 1.66.0 with its bundled Chromium (chromium-1259) and the installed Microsoft Edge 159.0.4402.55, on 2026-12-17/18.

## 1. Windows setup

1. Install Node.js 24 or later (tested 26.14) with npm: `winget install OpenJS.NodeJS` (or the current LTS installer from nodejs.org). Check with `node --version`.
2. Install the app's exact dependencies (uses `package-lock.json`):

   ```powershell
   cd D:\Document\KMMX-ControlPanel\app
   npm ci
   ```

3. Install the browser Playwright needs, once per Playwright version:

   ```powershell
   npx playwright install chromium
   ```

   The Edge project uses the Microsoft Edge already installed with Windows (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`). If Playwright reports Edge missing, run `npx playwright install msedge` from an elevated PowerShell, or skip it with `npx playwright test --project=chromium`.

## 2. Scripts and ports

| Script | Does |
| --- | --- |
| `npm run dev` | Dev server, http://localhost:5183, also on the LAN as `http://<PC-IP>:5183` (no service worker) |
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`) |
| `npm run build` | Type check, then static build to `dist/` |
| `npm run preview` | Serves `dist/` at http://localhost:4183 |
| `npm run test:e2e` | Builds, starts the preview (4183) and the mockup server (4184), runs every Playwright project |

| Port | Used by |
| --- | --- |
| 5183 | `npm run dev` |
| 4183 | `npm run preview` (Playwright reuses a running one outside CI) |
| 4184 | `tests/support/static-server.mjs`: the repository root, so the mockup can be screenshotted |
| 4185 | Update test, Chromium project (`tests/pwa.spec.ts`) |
| 4186 | Update test, Edge project |
| 4173 | Not ours (another process on this PC); left alone |

Playwright projects (`playwright.config.ts`):

| Project | Browser | Specs |
| --- | --- | --- |
| `chromium` | Bundled Chromium, Desktop Chrome profile | Everything except `mobile.spec.ts`: smoke, flows, features, persistence, pwa, visual (pixel comparisons), motion |
| `msedge` | Installed Edge (`channel: 'msedge'`) | smoke, flows, features (keyboard, sticky, touch), persistence, pwa. **Pixel comparisons and motion notes stay Chromium-only.** |
| `android-emulation-360x800` / `-390x844` | Bundled Chromium with Playwright's **Pixel 7 emulation** (Android UA, touch, `isMobile`, DPR 2.625) at the phone reference sizes | flows, mobile. **Emulation, not a phone.** |

Run one project with `npx playwright test --project=msedge`. Visual images land in `test-results/visual/`, motion notes in `test-results/motion/` (both gitignored, regenerated on each run).

## 3. Folder ownership

| Path | Owns |
| --- | --- |
| `src/main.tsx` | Startup: loads saved preferences, creates the simulator and **injects it** into `createSession`, creates navigation, starts the PWA, renders `<App>` |
| `src/app.tsx` | Composes the features; splash, panel boot, body state classes, history and Settings transitions |
| `src/components/ui/` | Shared controls: dot icons, wordmark, sliding toggle, switch track, option button, dialog, notice |
| `src/components/layout/` | Header, page column, face-page grid, imprint |
| `src/features/pairing/` | LED splash (`ledField.ts`) and boot console |
| `src/features/dashboard/` | Quick settings tiles, Edit mode and tray |
| `src/features/library/` | Eye/Mouth tiles, Shuffle, lip sync row |
| `src/features/preview/` | Face canvas (`drawFace.ts`), slots, reactions |
| `src/features/settings/` | Settings page, the five category panels, building blocks in `controls.tsx` |
| `src/features/connection/` | Device, restart-confirm and disconnected dialogs, demo (Simulate) controls |
| `src/device/` | `types.ts` (the `Device` interface, commands, events) and `simulator.ts` (timers, telemetry, capabilities, write results) |
| `src/state/` | `session.ts` (signals and actions; views call these, never the device), `defaults.ts` (mockup defaults and ranges), `navigation.ts` (history levels), `preferences.ts` + `storage.ts` (the saved subset), `lipSync.ts`, `connection.ts`, `pairing.ts`, `context.ts` |
| `src/hooks/` | `useReducedMotion` |
| `src/styles/` | Tokens, fonts, global rules, shared keyframes |
| `src/utils/` | `dissolve.ts` (dot dissolve), `haptics.ts` (vibration) |
| `src/pwa.ts` | Service worker registration and automatic update |
| `public/` | Fonts with OFL licences, install icons, favicons, maker GIF |
| `tests/` | Playwright specs; `tests/support/` holds the test-only page setup and static servers |

## 4. How to add a control (walk-through: Tap sensitivity)

`tapSensitivity` (Settings › Motion & gestures › Gesture detection) is a complete slider control. A new one follows the same five places:

1. **Value and default**: add the field to the category interface and to `SETTINGS_DEFAULTS` in `src/state/defaults.ts` (`MotionSettings.tapSensitivity: number`, default `50`). Keys must be unique across categories; `CATEGORY_OF` and `SettingKey` derive from this automatically.
2. **Range** (sliders only): add `tapSensitivity: { label: 'Tap sensitivity', min: 0, max: 100, step: 1, unit: '%', icon: 'sense' }` to `RANGES`. Label, output text (`formatRange`) and fill (`rangeFill`) come from here.
3. **View**: place `<SettingSlider id="tapSensitivity" />` in the panel (`src/features/settings/MotionPanel.tsx`). The slider calls `session.setSetting` on input (preview only) and `session.commitSetting` on release, which sends one `{ setting: 'config', changes }` write through the device and runs the 450 ms busy / failure path. For a toggle use `<Option aria-pressed={…} onClick={() => session.changeSetting(key, !value)}>`; add the key to the card's `reset={[…]}` list so its reset button covers it.
4. **Device**: nothing to add for a `config` setting: `DeviceWrite` already carries any `SettingValue`. Only a new kind of command needs a new `DeviceWrite` member in `src/device/types.ts` and handling in `simulator.ts` (and later in the BLE adapter). If the controller exposes it, add a row to the Bluetooth details list in `src/features/settings/DevicePanel.tsx` (`['Tap sensitivity', '<uuid>', () => motion.tapSensitivity]`).
5. **Tests**: a Vitest case in `src/state/session.test.ts` for any rule beyond a plain value; a Playwright step in `tests/features.spec.ts` (find it by its accessible name, e.g. `getByRole('slider', { name: 'Tap sensitivity' })`). If it should survive a restart, it must also be added to the allowlist in `src/state/preferences.ts` and validated in `src/state/storage.ts` (with a `storage.test.ts` case); live device values are not saved by design.

## 5. How to test updates

**Automated** (part of `npm run test:e2e`): `tests/pwa.spec.ts` › "two open windows reload once to the new build, keep preferences and start offline". It builds `build-A` into a temp folder, serves it on 4185 (Edge 4186), opens two windows, saves a layout, rebuilds `build-B` into the same folder at the same origin, fires `focus`, and checks both windows reload exactly once (`load` counts `[2, 2]`), show `<html data-build="build-B">`, keep the layout, leave one precache, and start build B with the server stopped. Run just this test with `npx playwright test tests/pwa.spec.ts -g "two open windows"`.

**Manual**: see 9c below.

## 6. Where a future Web Bluetooth adapter belongs

- Implement the `Device` interface from `src/device/types.ts` in a new file, e.g. `src/device/webBluetooth.ts`. Map `pair()` to `navigator.bluetooth.requestDevice(...)` and GATT connect, emit the same `pairing-step` / `connected` / `settings-read` / `write-result` / `fps` / `disconnected` events, and turn each `DeviceWrite` into characteristic writes per [`BLE_INTERFACE.md`](../../BLE_INTERFACE.md) (the root controller's `src/core/ble.js` is the working reference).
- Swap it in at the **single injection point** in `src/main.tsx`: `createSession(createSimulator(), …)` → `createSession(createWebBluetoothDevice(), …)`. Views and state stay unchanged; views never call browser BLE or microphone APIs.
- `requestDevice` must run in the foreground page, directly from a user gesture: call it from the splash Connect / Reconnect click handlers' path to `device.pair()` / `connect()` with no `await` before the chooser opens (check this path when wiring the adapter).
- Before connecting real hardware, check the [Chrome Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth) and the [MDN Web Bluetooth API reference](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API), and review V2 and V4 capabilities (including V4 fan support) against the repository protocol. Real microphone access is also out of this release.
- Note: an automatic PWA update reloads every window and would drop a live BLE connection.

## 7. Acceptance checklist

Command results from the M6 runs: clean install (`app/node_modules` and `app/dist` deleted, `npm ci`: 482 packages), `npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 74/74, `npm run build` ok (precache 15 entries, 1302 KiB), `npm run test:e2e` **92/92 passed** (chromium 47, msedge 29, android-emulation-360x800 8, android-emulation-390x844 8). Root `node --test tests/*.test.cjs` 21/21. The pre-change baseline e2e run (44 Chromium tests) also passed.

| Item | Status | Evidence |
| --- | --- | --- |
| Clean install, type checking, linting, unit tests, browser tests and static build pass | **Pass** | Results above |
| Existing controller and its tests still work; Pages workflow excludes the preview | **Pass** | Root viseme tests 21/21. The "Stage production files" step of `.github/workflows/deploy.yml` was simulated on a `git archive HEAD` checkout into a scratch folder: 124 staged files, no `app/` path, no `KMMX-PWA-PLAN.md`, no `kmmx-panel` string; `CNAME`, `index.html`, `sw.js`, `manifest.json`, `asset/`, `assets/`, `src/` present. Root `index.html`, `src/`, `sw.js`, `tests/`, `mockups/` untouched since M1 |
| Compare splash, connected and offline dashboard, library, dialogs and settings at the reference sizes; fonts, spacing, colours, artwork, sticky regions, transitions | **Pass** (Chromium) | `visual.spec.ts`: 80 comparisons at 360×800, 390×844, 768×1024, 1440×900 and 499/501/759/761/819/821/1019/1021 px; 77 identical, 3 at 0.003 % (section 8); gate 2 %. Sticky: features "phone: header hides…", "desktop Settings: the category list stays…". Transitions: `motion.spec.ts` notes (section 8). Edge and real phones not pixel-compared |
| Keyboard, touch, reduced motion, browser Back and responsive changes in desktop Chrome, Edge and Android Chrome | **Pass** for Chrome and Edge; **Pass (emulation only)** for Android; **Not verified** on a real Android phone | Chrome + Edge: `features.spec.ts` (tab order and focus ring, dialog focus trap and return, ←/→ on pills and gate, touch drags via CDP, lip meter still under reduced motion, phone/desktop Back, 760 px resize keeps detail). Android emulation: `mobile.spec.ts` (Android UA, `pointer: coarse`, no sideways scroll, 3-column library, ≥40 px tap targets, touch drag on Eye/Mouth pill and noise gate, touch swipe scroll condenses the header, Settings list → category → Back ×2) + `flows.spec.ts`. Real phone: manual check 9b |
| Simulated controls and error paths without real device or microphone access | **Pass** | Every flow test asserts no `bluetooth.*`, `getUserMedia`, `permissions.query` or geolocation call and no console errors, with permissions cleared. Error paths: "fail next change…", "restart confirm, lose connection and reconnect"; Vitest `session.test.ts`, `simulator.test.ts` (450 ms busy timer, one-shot failure, recovery on the next change, fake timers) |
| Preference persistence, invalid storage recovery, reset of transient state | **Pass** | `persistence.spec.ts` (4 tests, Chromium and Edge); `storage.test.ts`, `preferences.test.ts` (missing, malformed, wrong version, invalid fields, unavailable storage) |
| Installation, offline restart, automatic reload in two windows, offline access to the updated version | **Pass (automated, Chromium and Edge)**; **Not verified** by hand in the browser install UI | `pwa.spec.ts`: manifest + CDP installability (Edge reports only `in-incognito`, the off-the-record test profile, filtered), offline start with fonts / Continue offline / pairing, two-window update. Real install from the browser UI: manual checks 9a and 9c |
| Record evidence, remaining differences and untested physical devices | **Pass** | This document |

## 8. Known differences

### Visual (Chromium, against `mockups/nothing-mockup.html`)

| View | Diff |
| --- | --- |
| `settings-768x1024`, `settings-display-768x1024` | 0.003 % (35 px), at x 368–419, y 395–403 |
| `settings-offline-768x1024` | 0.003 % (35 px), at x 368–419, y 525–533 |
| All other 77 views | 0 px |

The 35 px are anti-aliasing of the "Face 80%" label in the Display zone picker at 768 px wide; side by side the crops are identical to the eye. Masked in both pages (simulated random/clock readings): the header FPS gauge and the Lip sync tile reading.

### Motion at normal speed (Chromium, 390×844, notes only, no pixel gate)

`tests/motion.spec.ts` writes 7 screenshots and `notes.json` to `test-results/motion/`. Last run: splash LED field animates while idle; Connect → "Connected" 4921 ms (reference 4700 ms plus a 200 ms+ test polling margin); Connect → splash removed 6443 ms (reference 6300 ms); 28 animations running right after the panel boot; Settings open including the dissolve 486 ms; the default Gradient face holds still; offline, the only running CSS animation is the fan spinner (logo pulse off, as specified). Screenshot 04 shows the logo dots flying to the header mark; 06 shows the dot dissolve mid-way.

### Intentional differences from the mockup (user decisions)

1. Tapping a sliding pill saves the change (mockup: a tap saves nothing).
2. Dragging the Lip sync noise gate saves on release (mockup: never saves).
3. The BLE "Orientation" row shows the live recentered values (mockup: a fixed sample).
4. All five Settings panels stay mounted, so mouth-shape editing mode and sample playback last for the visit.
5. "Microphone sensitivity" in the plan = the Lip sync noise gate (saved, 50–10000).
6. The per-sound mouth-shape sensitivities (AH, EE, OH, OO, TH) are live device values and are not persisted.
7. "UI preferences" = quick-tile order and visibility only.
8. Custom palettes persist (the mockup keeps them in memory). The header FPS reading renders at 14 px as the mockup's cascade does (see REFERENCE.md).

## 9. Manual checks for the user

These need a person (the browser install UI and a real phone cannot be driven by the tests). Record the outcome next to each step.

### 9a. Install from the preview in desktop Chrome and in Edge

1. Build and serve:

   ```powershell
   cd D:\Document\KMMX-ControlPanel\app
   npm run build
   npm run preview
   ```

2. In **Chrome**, open http://localhost:4183/. Wait a few seconds (the service worker precaches), then use the install icon at the right of the address bar (or ⋮ › Cast, save and share › Install page as app…). Install "KMMX Control Panel".
3. In **Edge**, open http://localhost:4183/ and install via the address-bar app icon (or … › Apps › Install this site as an app).
4. Stop the server: press `Ctrl+C` in the preview window. Check that http://localhost:4183/ no longer loads in a normal tab.
5. Open the installed app from the Start menu (once for Chrome's copy, once for Edge's). It must open on the "Tap to pair" splash with the dot fonts.
6. Tap **Connect**: the pairing run ends at "Connected" and the face page shows "KMMX V4 · Connected". Choose an eye.
7. Close and reopen the app, choose **Continue offline**: the face page shows "Disconnected". Open Settings and go Back.
8. Optional clean-up: uninstall from the app's ⋮ menu (Chrome) or edge://apps (Edge).

### 9b. Android Chrome on a real phone (USB port forwarding)

1. On the phone: Settings › About phone › tap Build number 7 times; then Developer options › enable **USB debugging**. Connect by USB and accept the "Allow USB debugging" prompt.
2. On the PC: `npm run build`, then `npm run preview` (leave it running).
3. In desktop Chrome open `chrome://inspect/#devices`, tick **Discover USB devices**, click **Port forwarding…**, add port `4183` → `localhost:4183`, tick **Enable port forwarding**, Done. The phone should be listed.
4. On the phone in Chrome open `http://localhost:4183/` (localhost counts as a secure origin, so the service worker and install work).
5. Install: ⋮ › **Add to Home screen** › Install.
6. Check layout: splash, face page, library (3 columns), quick tiles, Settings list and a category, the device dialog. Nothing scrolls sideways; text is not cut off.
7. Check touch: drag the Eye/Mouth pill; drag Settings › Lip sync › the microphone gauge (noise gate); swipe the face page (header condenses, preview sticks); Android Back from a Settings category returns to the list, then to the face.
8. Go offline: airplane mode **and** stop the preview (`Ctrl+C`). Close the app from recents and reopen it from the home screen: splash shows, Connect pairs (simulated), Continue offline works.
9. Note phone model, Android and Chrome versions, and results. Remove port forwarding afterwards if you like.

### 9c. Two installed windows update after a second build

1. With the preview running (`npm run build; npm run preview`), open the installed app (from 9a) **twice** (open it, then ⋮ › New window, or launch it again).
2. In one window: Continue offline › Edit › remove the Glitch tile › Done.
3. In PowerShell (DevTools › Elements shows `<html data-build="…">` per build; set a marker to tell builds apart):

   ```powershell
   # Ctrl+C the running preview first, then:
   $env:KMMX_BUILD = "manual-B"; npm run build; Remove-Item Env:KMMX_BUILD
   npm run preview
   ```

4. Click into each app window (focus triggers the update check). Within a few seconds both windows reload by themselves, once, with no prompt, back at the pairing splash.
5. In each window press `F12` › Console and run `document.documentElement.dataset.build`: it prints `manual-B`. Continue offline: Glitch is still hidden. Neither window keeps reloading.
6. Stop the preview (`Ctrl+C`), close both windows, reopen the app: it starts with build `manual-B` offline.

## 10. Test hygiene: frozen time and randomness (tests only)

`tests/support/page-setup.ts` › `preparePage` freezes `Date` at `2026-12-17T12:00:00Z` with Playwright's `page.clock.setFixedTime` (timers keep running, so the simulated pairing and write timings stay real), replaces `Math.random` with a seeded generator, and records hardware-permission calls. All of it is injected by Playwright; `flows.spec.ts` › "tests run with a frozen wall clock and seeded randomness" checks it. Simulated timing itself is verified in Vitest with fake timers. Leak check on the production build: `grep -rlE "__permissionCalls|setFixedTime|2f6b1d|3107613|playwright|FROZEN_TIME" dist` finds nothing. The simulator's injectable `random` option defaults to `Math.random`; `<html data-build>` is a deliberate build marker, not a test hook.

## 11. Unresolved test failures

None in the final run (92/92). Fixed during M6, all in tests, none in the app:

- `features.spec.ts` › "fail next change, offer an update, and capability toggles" clicked capability toggles after "Offer an update", which closes the dialog (as in the mockup); Chromium won the race, Edge did not. The toggles now come first.
- Edge's installability check returns `in-incognito` for Playwright's test profile; that one id is filtered.
- Vite 8 refuses two concurrent builds of one project; the Chromium and Edge update tests build into separate temp folders, so they pass `--bypass-lock`.
- CDP `Input.synthesizeScrollGesture` with touch does not scroll in emulation; the swipe uses raw touch events.

## 12. npm audit

`npm audit`: 9 moderate, all in build-time dev dependencies (`css-what` / `css-select` / `node-html-parser` via `vite-prerender-plugin` from `@preact/preset-vite`; `glob` / `minimatch` via `workbox-build` from `vite-plugin-pwa`). `npm audit --omit=dev`: **0 vulnerabilities** (nothing reaches the shipped files). The offered `npm audit fix --force` downgrades `@preact/preset-vite` and `workbox-build` (breaking), so it was not applied; revisit when those packages update.

Also noted, not changed (outside `app/`): the Pages staging step also uploads `.claude/launch.json`, `.vscode/settings.json` and `.gitignore`, as before M1.

## 13. Untested physical devices and hardware

- **Android phone and tablet**: not tested on hardware; only Pixel 7 emulation at 360×800 and 390×844. Manual check 9b.
- **Browser install UI** (Chrome, Edge): not exercised; installability is checked through CDP. Manual check 9a.
- **Two installed app windows** (standalone): automated with two browser tabs, not installed windows. Manual check 9c.
- **Tablet 768×1024 on a touch device**, high-DPI desktop screens: pixel comparisons ran at device scale factor 1 only.
- **Real KMMX controller over BLE, microphone**: out of scope for this release (simulator only).
