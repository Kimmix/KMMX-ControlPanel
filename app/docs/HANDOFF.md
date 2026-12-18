# Handoff: KMMX Control Panel PWA

First release (simulated devices) and the live-hardware phase (Web Bluetooth, section 14; hardware checklist in [`HARDWARE-TEST.md`](HARDWARE-TEST.md)).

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
| `npm run dev` | Dev server, http://localhost:5183, also on the LAN as `http://<PC-IP>:5183` (no service worker). The LAN address is not a secure origin, so a phone there gets demo mode (no Web Bluetooth); use USB port forwarding for a real suit |
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`) |
| `npm run build` | Type check, then static build to `dist/` |
| `npm run preview` | Serves `dist/` at http://localhost:4183 |
| `npm run test:e2e` | Builds, starts the preview (4183), runs every Playwright project |

| Port | Used by |
| --- | --- |
| 5183 | `npm run dev` |
| 4183 | `npm run preview` (Playwright reuses a running one outside CI) |
| 4185 | Update test, Chromium project (`tests/pwa.spec.ts`) |
| 4186 | Update test, Edge project |
| 4173 | Not ours (another process on this PC); left alone |

Playwright projects (`playwright.config.ts`):

| Project | Browser | Specs |
| --- | --- | --- |
| `chromium` | Bundled Chromium, Desktop Chrome profile | Everything except `mobile.spec.ts`: smoke, flows, features, persistence, pwa, motion |
| `msedge` | Installed Edge (`channel: 'msedge'`) | smoke, flows, features (keyboard, sticky, touch), persistence, pwa. **Pixel comparisons and motion notes stay Chromium-only.** |
| `android-emulation-360x800` / `-390x844` | Bundled Chromium with Playwright's **Pixel 7 emulation** (Android UA, touch, `isMobile`, DPR 2.625) at the phone reference sizes | flows, mobile. **Emulation, not a phone.** |

Run one project with `npx playwright test --project=msedge`. Motion notes land in `test-results/motion/` (gitignored, regenerated on each run).

## 3. Folder ownership

| Path | Owns |
| --- | --- |
| `src/main.tsx` | Startup: loads saved preferences, picks the device (`device/select.ts`: real suit or demo) and **injects it** into `createSession`, creates navigation, starts the PWA, renders `<App>` |
| `src/app.tsx` | Composes the features; splash, panel boot, body state classes, history and Settings transitions |
| `src/components/ui/` | Shared controls: dot icons, wordmark, sliding toggle, switch track, option button, dialog, notice |
| `src/components/layout/` | Header, page column, face-page grid, imprint |
| `src/features/pairing/` | LED splash (`ledField.ts`) and boot console |
| `src/features/dashboard/` | Quick settings tiles, Edit mode and tray |
| `src/features/library/` | Eye/Mouth tiles, Shuffle, lip sync row |
| `src/features/preview/` | Face canvas (`drawFace.ts`), slots, reactions |
| `src/features/settings/` | Settings page, the five category panels, building blocks in `controls.tsx` |
| `src/features/connection/` | Device, restart-confirm and disconnected dialogs (opens on every dropped link), demo (Simulate) controls (demo mode only) |
| `src/device/` | `types.ts` (the `Device` interface, commands, events); `simulator.ts` (demo mode: timers, telemetry, capabilities, write results); `bluetooth.ts` (the Web Bluetooth adapter); `protocol.ts` (UUIDs, encoders, decoders); `settingsCodec.ts` (panel settings ↔ GATT writes and reads); `webBluetooth.ts` (API types); `select.ts` (real or demo); `debug.ts` (`?debug=ble` log); `support.ts` (feature detection). Only `src/state/session.ts` uses a Device |
| `src/state/` | `session.ts` (signals and actions; views call these, never the device), `defaults.ts` (mockup defaults and ranges), `navigation.ts` (history levels), `preferences.ts` + `storage.ts` (the saved subset), `lipSync.ts`, `connection.ts`, `pairing.ts`, `context.ts` |
| `src/hooks/` | `useReducedMotion` |
| `src/styles/` | Tokens, fonts, global rules, shared keyframes |
| `src/utils/` | `dissolve.ts` (dot dissolve), `haptics.ts` (vibration) |
| `src/pwa.ts` | Service worker registration and automatic update |
| `public/` | Fonts with OFL licences, install icons, favicons, maker GIF |
| `tests/` | Playwright specs (existing specs run in demo mode, `/?demo`; `hardware.spec.ts` runs real-suit mode against a fake Bluetooth stack); `tests/support/` holds the test-only page setup, static servers and `fakeBluetooth.ts` (fake GATT server, shared with Vitest) |

## 4. How to add a control (walk-through: Tap sensitivity)

`tapSensitivity` (Settings › Motion & gestures › Gesture detection) is a complete slider control. A new one follows the same five places:

1. **Value and default**: add the field to the category interface and to `SETTINGS_DEFAULTS` in `src/state/defaults.ts` (`MotionSettings.tapSensitivity: number`, default `50`). Keys must be unique across categories; `CATEGORY_OF` and `SettingKey` derive from this automatically.
2. **Range** (sliders only): add `tapSensitivity: { label: 'Tap sensitivity', min: 0, max: 100, step: 1, unit: '%', icon: 'sense' }` to `RANGES`. Label, output text (`formatRange`) and fill (`rangeFill`) come from here.
3. **View**: place `<SettingSlider id="tapSensitivity" />` in the panel (`src/features/settings/MotionPanel.tsx`). The slider calls `session.dragSetting` while it moves (shown at once, sent throttled, not saved) and `session.commitSetting` on release, which sends one `{ setting: 'config', changes }` write through the device and runs the 450 ms busy / failure path. For a toggle use `<Option aria-pressed={…} onClick={() => session.changeSetting(key, !value)}>`; add the key to the card's `reset={[…]}` list so its reset button covers it.
4. **Device**: nothing to add for a `config` setting: `DeviceWrite` already carries any `SettingValue`. Only a new kind of command needs a new `DeviceWrite` member in `src/device/types.ts` and handling in `simulator.ts` (and later in the BLE adapter). If the controller exposes a new readable characteristic, add it to `UUIDS` in `src/device/protocol.ts` and give it a row and a decoder in `src/device/raw.ts` (`BLE_ROWS`, `FORMATS`): Bluetooth details shows the bytes the suit sent, decoded in the firmware's units.
5. **Tests**: a Vitest case in `src/state/session.test.ts` for any rule beyond a plain value; a Playwright step in `tests/features.spec.ts` (find it by its accessible name, e.g. `getByRole('slider', { name: 'Tap sensitivity' })`). If it should survive a restart, it must also be added to the allowlist in `src/state/preferences.ts` and validated in `src/state/storage.ts` (with a `storage.test.ts` case); live device values are not saved by design.

## 5. How to test updates

**Automated** (part of `npm run test:e2e`): `tests/pwa.spec.ts` › "two open windows reload once to the new build, keep preferences and start offline". It builds `build-A` into a temp folder, serves it on 4185 (Edge 4186), opens two windows, saves a layout, rebuilds `build-B` into the same folder at the same origin, fires `focus`, and checks both windows reload exactly once (`load` counts `[2, 2]`), show `<html data-build="build-B">`, keep the layout, leave one precache, and start build B with the server stopped. Run just this test with `npx playwright test tests/pwa.spec.ts -g "two open windows"`.

**Manual**: see 9c below.

## 6. The Web Bluetooth adapter

Done in the live-hardware phase: `src/device/bluetooth.ts`, injected at the single injection point through `src/device/select.ts`. See section 14.

## 7. Acceptance checklist

Command results from the M6 runs: clean install (`app/node_modules` and `app/dist` deleted, `npm ci`: 482 packages), `npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 74/74, `npm run build` ok (precache 15 entries, 1302 KiB), `npm run test:e2e` **92/92 passed** (chromium 47, msedge 29, android-emulation-360x800 8, android-emulation-390x844 8). Root `node --test tests/*.test.cjs` 21/21. The pre-change baseline e2e run (44 Chromium tests) also passed.

| Item | Status | Evidence |
| --- | --- | --- |
| Clean install, type checking, linting, unit tests, browser tests and static build pass | **Pass** | Results above |
| Existing controller and its tests still work; Pages workflow excludes the preview | **Superseded** | At 2.0 the old controller was removed (git tag `1.0`) and the workflow builds and deploys `app/dist`. |
| Compare splash, connected and offline dashboard, library, dialogs and settings at the reference sizes; fonts, spacing, colours, artwork, sticky regions, transitions | **Retired** (2026-12-18) | The pixel comparison against `mockups/nothing-mockup.html` (`visual.spec.ts`) was removed: the app has moved past the mockup and no longer has to match it. Sticky regions are still covered by features "phone: header hides…", "desktop Settings: the category list stays…"; transitions by `motion.spec.ts` notes |
| Keyboard, touch, reduced motion, browser Back and responsive changes in desktop Chrome, Edge and Android Chrome | **Pass** for Chrome and Edge; **Pass (emulation only)** for Android; **Not verified** on a real Android phone | Chrome + Edge: `features.spec.ts` (tab order and focus ring, dialog focus trap and return, ←/→ on pills and gate, touch drags via CDP, lip meter still under reduced motion, phone/desktop Back, 760 px resize keeps detail). Android emulation: `mobile.spec.ts` (Android UA, `pointer: coarse`, no sideways scroll, 3-column library, ≥40 px tap targets, touch drag on Eye/Mouth pill and noise gate, touch swipe scroll condenses the header, Settings list → category → Back ×2) + `flows.spec.ts`. Real phone: manual check 9b |
| Simulated controls and error paths without real device or microphone access | **Pass** | Every flow test asserts no `bluetooth.*`, `getUserMedia`, `permissions.query` or geolocation call and no console errors, with permissions cleared. Error paths: "fail next change…", "restart confirm, lose connection and reconnect"; Vitest `session.test.ts`, `simulator.test.ts` (450 ms busy timer, one-shot failure, recovery on the next change, fake timers) |
| Preference persistence, invalid storage recovery, reset of transient state | **Pass** | `persistence.spec.ts` (4 tests, Chromium and Edge); `storage.test.ts`, `preferences.test.ts` (missing, malformed, wrong version, invalid fields, unavailable storage) |
| Installation, offline restart, automatic reload in two windows, offline access to the updated version | **Pass (automated, Chromium and Edge)**; **Not verified** by hand in the browser install UI | `pwa.spec.ts`: manifest + CDP installability (Edge reports only `in-incognito`, the off-the-record test profile, filtered), offline start with fonts / Continue offline / pairing, two-window update. Real install from the browser UI: manual checks 9a and 9c |
| Record evidence, remaining differences and untested physical devices | **Pass** | This document |

## 8. Known differences

### Visual

The mockup (`mockups/nothing-mockup.html`) is no longer a target: it stays in the repository as an early design study, and there is no pixel comparison against it.

### Motion at normal speed (Chromium, 390×844, notes only, no pixel gate)

`tests/motion.spec.ts` writes 7 screenshots and `notes.json` to `test-results/motion/`. Last run: splash LED field animates while idle; Connect → "Connected" 4921 ms (reference 4700 ms plus a 200 ms+ test polling margin); Connect → splash removed 6443 ms (reference 6300 ms); 28 animations running right after the panel boot; Settings open including the dissolve 486 ms; the default Gradient face holds still; offline, the only running CSS animation is the fan spinner (logo pulse off, as specified). Screenshot 04 shows the logo dots flying to the header mark; 06 shows the dot dissolve mid-way.

### Differences from the mockup (user decisions, kept for history)

1. Tapping a sliding pill saves the change (mockup: a tap saves nothing).
2. Dragging the Lip sync noise gate saves on release (mockup: never saves).
3. The BLE "Orientation" row shows the live values the suit reports (mockup: a fixed sample).
4. All five Settings panels stay mounted, so mouth-shape editing mode and sample playback last for the visit.
5. "Microphone sensitivity" in the plan = the Lip sync noise gate (saved, 0–10000; 0 keeps the gate open).
6. The per-sound mouth-shape sensitivities (AH, EE, OH, OO, TH) are live device values and are not persisted.
7. "UI preferences" = quick-tile order and visibility only.
8. Custom palettes persist (the mockup keeps them in memory). The header FPS reading renders at 14 px as the mockup's cascade does (see REFERENCE.md).
9. The microphone gauge and history scale to the recent readings and the gate (`micScale` in `src/state/lipSync.ts`, 100–10000 on round steps, top value shown in the history's corner; the mockup is fixed at 10000). The scale holds still while a gate marker is dragged. Lip sync views differ from the mockup by ≤ 0.01 % (the label).
10. Sliders, the gate markers and the mouth-shape sensitivities send to the device while they move: at most one write per setting every `LIVE_WRITE_MS` (100 ms, latest value), and the release always writes and is the only value saved. The Bluetooth queue merges a newer write into one still waiting for the same characteristic, so a drag never builds a backlog (mockup: writes on release only).
11. Sliders use `touch-action: pan-y` (mockup: `pan-x`), and on touch they wait for a sideways drag (`useTouchSlider`): a vertical swipe that starts on a slider scrolls the page without changing it, and a tap still sets the value where it lands.
12. Phone smoothness: live readings (FPS, mic meter, head angle) re-render only the element that shows them, dot icons skip unchanged re-renders, and the logo light and fan spin on HTML elements so their endless animations stay on the compositor. Never import `preact/compat`: it makes every `onChange` fire on input, which saves slider values mid-drag.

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

Since 2.0, `.github/workflows/deploy.yml` builds `app/` (after typecheck, lint and unit tests) and uploads only `app/dist` plus `CNAME`, so the root controller, `.claude/`, `.vscode/` and `.gitignore` are no longer published. Playwright does not run in CI; run `npm run test:e2e` locally before releasing.

## 13. Untested physical devices and hardware

- **Android phone and tablet**: not tested on hardware; only Pixel 7 emulation at 360×800 and 390×844. Manual check 9b.
- **Browser install UI** (Chrome, Edge): not exercised; installability is checked through CDP. Manual check 9a.
- **Two installed app windows** (standalone): automated with two browser tabs, not installed windows. Manual check 9c.
- **Tablet 768×1024 on a touch device**, high-DPI desktop screens: pixel comparisons ran at device scale factor 1 only.
- **Real KMMX controller over BLE**: implemented (section 14) and tested against a fake GATT server only. First real-hardware run: [`HARDWARE-TEST.md`](HARDWARE-TEST.md).

## 14. Live hardware (Web Bluetooth)

Branch `pwa-ble` (from `pwa-app`). The panel drives a real KMMX controller over Web Bluetooth; the simulator stays as demo mode. Nothing outside `app/` changed.

### Device modes

| Mode | Chosen when | Device |
| --- | --- | --- |
| Real suit (default) | `navigator.bluetooth` exists (Chrome / Edge on a secure origin: `localhost` or `https://`) | `createBleDevice` (`src/device/bluetooth.ts`) |
| Demo | the address has `?demo` (the splash link **No suit nearby? Try the demo**), or the browser has no Web Bluetooth (Firefox, Safari, the LAN `http://` dev address) | `createSimulator` (`src/device/simulator.ts`), exactly the mockup |

`src/device/select.ts` decides once at startup; switching reloads the page. Demo mode runs the mockup's simulated suit (the demo link, real-suit wording and Bluetooth behaviour only exist in real-suit mode). The Simulate demo controls show in demo mode only.

### Wiring

- `src/device/protocol.ts`: UUIDs (from `src/config/ble-config.js`), required/optional characteristics (from `src/core/ble.js`), pure encoders and decoders.
- `src/device/settingsCodec.ts`: `planWrites(change, known)` turns each `DeviceWrite` into GATT writes; `decodeRead(raw)` turns a settings read into panel values; `READ_ORDER` follows the root's `readFaceState` / `readSettingsState`.
- `src/device/bluetooth.ts`: `pair()` emits "Searching..." and calls `requestDevice({ filters: [{ services: [SERVICE] }] })` synchronously inside the Connect tap; then `gatt.connect()` (2 retries with 500 ms / 1 s backoff on a dropped link, 200 ms settle), `getPrimaryService`, discovery of 21 characteristics (5 required), notifications for Display FPS, Orientation, Viseme status and Viseme scores (listener attached before `startNotifications` and the first read), firmware commit, then `connected` and a full settings read (`settings-read` with the values). One GATT operation in flight with a 50 ms gap (`BLECharacteristicManager`); queued operations are dropped on disconnect. Writes report one `write-result` when the queue drains (busy / failure notice UX unchanged). `connect()` (Reconnect) reuses the in-memory device, else `getDevices()`, else the chooser; a remembered device that cannot be reached makes the next Reconnect open the chooser. `restart()` writes `reboot = 01`, waits 3 s and reconnects (up to 6 tries, 2.5 s apart). An unexpected `gattserverdisconnected` emits `disconnected: lost`, which opens Device disconnected. `dispose()` removes every listener and closes the link.
- `src/state/session.ts`: read values replace the mockup defaults (not saved: the noise gate preference is only written by a user commit); device name (`KMMX V4` / `KMMX V2` from the fan characteristic, `KMMX` before pairing), id and firmware commit come from the device; orientation is the live reading as the suit reports it (Recenter is a firmware command, the panel never offsets it), `ready: false` shows "—"; lip-sync scores and microphone level come from the suit for a real device; mic faults change the Lip sync status text.
- Views never call Bluetooth or microphone APIs.

### Lip sync: the suit's microphone, not the browser's

The root controller never calls `getUserMedia`: the firmware analyses its **own** microphone and drives the mouth itself while the Viseme characteristic is 1 (BLE_INTERFACE.md › Facial Expressions). The panel turns lip sync on/off (`viseme`), tunes it (`visemeSettings`: noise gate = threshold, Mouth size = gain, Response; `visemeScales`: AH–TH sensitivities in hundredths) and shows what the controller reports: Viseme status RMS → microphone level and history (Lip sync page), mouth opening 0–60 → Lip sync tile meter, Viseme scores → mouth-shape bars, mic 1/2 → "isn't responding" / "didn't start" status text. The browser microphone is therefore not used; there is no microphone permission to deny. This is a deliberate deviation from the phase brief (which asked for getUserMedia), because streaming browser-made mouth writes would fight the firmware's own lip sync.

### Protocol coverage

| Characteristic | Read | Write | Notify | Panel control |
| --- | --- | --- | --- | --- |
| Face state | ✓ | ✓ 3 bytes, read back | | Library |
| Viseme | ✓ | ✓ 0/1 | | Lip sync switch |
| Lighting | ✓ | ✓ 10 bytes, brightness 0–100, read back | | Face, horn and cheek brightness, cheek colours |
| Display effect | ✓ | ✓ 11 bytes, thickness and speed 0–255, read back | | Effect, colours, thickness, speed, direction |
| Motion enable flags | ✓ | ✓ bits 0–4 | | Gestures, Boop / Gestures tiles |
| Tap sensitivity / Glitch intensity | ✓ | ✓ 0–100 | | Sliders |
| Glitch trigger | | ✓ 0–100 (Manual effect strength) | | Glitch tile, Trigger glitch |
| Slot machine enable | ✓ | ✓ 0/1 | | Slots |
| Fan speed (V4) | ✓ | ✓ 0–100 | | Fan tile, Cooling fan |
| Face sizes (V4 vector face) | ✓ | ✓ 3 bytes 50–200 | | Face size card |
| Viseme settings v2 | ✓ | ✓ 10 bytes, read back + status | | Noise gate, Mouth size, Response |
| Viseme scales v2 | ✓ | ✓ 11 bytes, read back | | AH–TH sensitivities |
| Viseme status v3 | ✓ | | ✓ | Mic level, tile meter, mic faults |
| Viseme scores | ✓ | | ✓ | Mouth-shape bars |
| Orientation v2 | ✓ | | ✓ (2 s stale) | Head tile, Motion page |
| Display FPS | ✓ | | ✓ | Header FPS gauge |
| Firmware commit | ✓ | | | Device information |
| Reboot | | ✓ 01 | | Restart |

**Grouped records (firmware 3.0).** Face state, Lighting and Display effect carry the face, brightness and effect; firmware 3.0 removed the 13 characteristics they replaced, and the panel requires the records (older firmware fails pairing with "Update the suit's firmware to 3.0 to use this panel."). A change to any field writes the whole record, built from what the panel knows, then reads it back and compares (the firmware rejects a whole record with any field out of range). Connecting reads 12 settings characteristics. All three Lighting brightnesses are percent of the hardware's full brightness (firmware 3.0 scales display and cheek to their 0–255 drive level); before 3.0 the panel's display percent went out as the raw level, so 100% was only 100/255. A brightness above 100 in a read is clamped to 100 rather than dropping the record.

**Spin** and **Recenter** are write-only firmware commands (`b9725d0a`, `b9725d0b`, one non-zero byte; firmware 2.3). Older firmware lacks them: the write fails with "not supported by this firmware" and the outdated-firmware notice shows. No characteristic exists for **Blink** or **Hearts** (preview only, the write reports success). **Manual effect strength** is the Glitch trigger's value, not a stored setting.

### BLE_INTERFACE.md vs the root code (root code followed)

1. Viseme settings: the spec gives default threshold 700 and range 50–10000, but its "default golden bytes" `02 00 00 50 41 …` encode threshold **13**, and "every reboot restores threshold 13". The root (`viseme.js`, commit "Update noise rejection threshold range") rejects anything below 50 and its tests use 700. Firmware 2.3 widened the range to 0–10000 and the panel follows it; the spec text now says 700.
2. Characteristic count: the spec says V2 24 / V4 26; the root knows 29 (the spec's summary omits Viseme scales/scores, Firmware commit, Glitch trigger etc.), and the mockup showed 25. The panel logs the real count; Bluetooth details lists the 27 readable ones the suit has (V4), and the demo's 25.
3. Required characteristics: the root requires Display brightness although its own UI never writes it; the panel does write it (Face brightness).
4. Brightness scales: effect options 1–2 are 0–255 on the wire (root sliders `max=255`); the spec only says "range depends". Display, horn and cheek brightness are 0–100: the firmware clamps cheek to 0–100 (`setCheekBrightness`, since firmware commit 500fc96), so the root's 0–255 cheek slider, which the panel copied until 2.4, turned anything from 40% up into full brightness.
5. Outdated-firmware notice: the root counts a missing Face sizes characteristic on V2 boards as outdated firmware; the spec lists Face sizes as V4-only, so the panel does not warn about it on a V2 (fan absent).
6. The spec has no Blink or Hearts command (see above); Spin and Recenter arrived in spec 2.3.

### Auto-update during a live connection

An automatic update reloads the page (M5, unchanged, no prompt), which drops the GATT link: the panel comes back at the pairing splash, as the plan accepts. Reconnect paths after the reload: **Connect** (device chooser, one click), or **Continue offline** › device button › **Reconnect** (no chooser, through `getDevices()`). `tests/hardware.spec.ts` › "after a reload (an automatic update), Reconnect finds the suit without the chooser" covers the second path; HARDWARE-TEST.md step 25–28 covers a real update.

### Debug log

`?debug=ble` or `localStorage['kmmx-panel:debug'] = 'ble'`: `[kmmx-ble] +1.23s …` lines for the chooser, device, discovery, every read and write (hex), notifications (at most once a second each), disconnects and failures. Off by default; nothing is logged otherwise.

### Tests

- Vitest: `src/device/protocol.test.ts` (every encoder/decoder, the root tests' golden packets, write plans for every control area, settings read), `src/device/bluetooth.test.ts` (adapter + session against `tests/support/fakeBluetooth.ts`: chooser in the gesture, read values, byte-exact writes, serialized writes with one result, write failure and recovery, viseme read-back mismatch, Refresh, suit microphone level / scores / faults, orientation stale and the Recenter command, lost link and reconnect without chooser and without duplicate listeners, getDevices after reload, unreachable → chooser, Disconnect, Restart, V2, dispose).
- Playwright: `tests/hardware.spec.ts` (Chromium and Edge) injects the fake into the page; every other spec runs `/?demo`.

### Deviations to accept

1. No browser microphone (see above).
2. Demo mode is a URL switch (`?demo`, link on the splash) rather than a toggle; the installed app starts in real-suit mode.
3. Blink and Hearts stay preview-only on a real suit; Spin and Recenter need firmware 2.3.
4. Real-suit wording: device dialog note, restart text, "Bluetooth controller", "Live readings from the suit's microphone", "Pause/Resume readings" (demo mode keeps the mockup's text).
5. The manifest description no longer says "simulated devices".

### Gate results (2026-12-18, Windows 11, Node 26.14)

`npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 119/119 (8 files), `npm run build` ok (precache 15 entries, 1325 KiB), `npm run test:e2e` **106/106** (the 92 earlier tests, now on `/?demo`, plus 7 hardware tests × Chromium and Edge; pixel comparisons unchanged: 77 identical, 3 at 0.003 %). Root `node --test tests/*.test.cjs` 21/21. Leak check: `grep -rlE "__fakeBt|createFakeBluetooth|fAkEiD|ignoreNextWrite|holdWrites|__permissionCalls|setFixedTime|2f6b1d|3107613|playwright|FROZEN_TIME" dist` finds nothing.

Not verified: any real KMMX board, real Chrome/Edge chooser UI, Android hardware. Follow [`HARDWARE-TEST.md`](HARDWARE-TEST.md).
