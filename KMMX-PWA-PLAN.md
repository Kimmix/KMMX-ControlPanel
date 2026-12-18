# KMMX Control Panel — Static PWA implementation plan

Build a maintainable static PWA that matches `mockups/nothing-mockup.html`. Release the interactive UI with simulated devices first. Integrate real BLE hardware in a later phase. Keep the preview local and exclude its directory from the GitHub Pages upload. Target desktop Chrome and Edge and Android Chrome across phone, tablet and desktop layouts.

> **Update (2026-12-18):** the app no longer has to match the mockup. It has moved past it, the pixel comparison was removed, and the mockup stays only as an early design study. The plan below is kept as written, for history.

The visual and behavioral reference was [nothing-mockup.html](mockups/nothing-mockup.html). This document describes planned work. No implementation or deployment is part of this planning step.

## Release boundaries

- Build the new app in its own directory alongside the working controller. Organize the new project around reusable components and keep the existing controller operational.
- Build reusable components with Preact and TypeScript. Use Tailwind CSS for styling.
- Match the mockup’s simulated pairing, microphone activity and device capabilities exactly. Add no new simulation scenarios.
- Support installation with a manifest and icons. Cache all required assets, including fonts and graphics, for offline startup after the first successful load. Automatically activate each detected update and reload all open app windows as soon as it is ready, without prompting. This interrupts active sessions and may discard unsaved changes.
- Keep real BLE and microphone access for a later phase. No hardware permissions are needed for the simulator.
- Ship HTML, CSS, JavaScript and assets only. No backend, server-side rendering or full Node.js framework.
- Preserve the root controller, [BLE interface specification](BLE_INTERFACE.md), tests and mockups. Limit changes outside the new app to deployment isolation and documentation.

## Proposed technology stack

| Tool | Responsibility |
| --- | --- |
| [Vite](https://vite.dev/guide/static-deploy) | Local server and static output |
| [Preact](https://preactjs.com/guide/v10/getting-started/) | Typed, reusable JSX components |
| TypeScript in strict mode | Component props, device commands, events and preference types |
| [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite) | Shared design tokens and layout utilities |
| [Preact Signals](https://preactjs.com/guide/v10/signals/) | State shared across features |
| [Vite PWA](https://vite-pwa-org.netlify.app/guide/auto-update) | Manifest, service worker, offline cache and automatic reload |
| Vitest | Unit tests for simulation, state and preferences |
| Playwright | Chromium interactions, screenshots and update tests |

Use Vite, the Tailwind Vite plugin and vite-plugin-pwa for static builds. Node.js runs only during development, testing and builds. Use Vitest for state tests and Playwright for Chromium screenshots and interaction checks against the HTML mockup.

## Project layout

Keep the standalone project in `app/`. Put shared controls in `src/components/` and pairing, dashboard, preview, library and settings in `src/features/`. Keep device types and simulation in `src/device/`.

```text
KMMX-ControlPanel/
├── app/
│   ├── public/
│   │   ├── fonts/
│   │   └── icons/
│   ├── src/
│   │   ├── assets/                 Face artwork and related resources
│   │   ├── components/
│   │   │   ├── ui/                 Controls shared across features
│   │   │   └── layout/             Header, panels and navigation
│   │   ├── features/
│   │   │   ├── pairing/
│   │   │   ├── dashboard/
│   │   │   ├── preview/
│   │   │   ├── library/
│   │   │   └── settings/
│   │   ├── device/
│   │   │   ├── types.ts
│   │   │   └── simulator.ts
│   │   ├── state/                  Shared state, actions and persistence
│   │   ├── hooks/                  Shared UI behavior
│   │   ├── styles/                 Tokens, global styles and animation rules
│   │   ├── utils/                  Shared pure functions
│   │   ├── app.tsx
│   │   └── main.tsx
│   ├── tests/
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── README.md
├── mockups/                        Original references
├── src/                            Existing controller
├── tests/                          Existing tests
├── sw.js                           Existing service worker
└── index.html                      Existing controller entry
```

Create shared folders when they have a concrete use. Keep feature-specific components, hooks, styles and tests close to the feature.

## Data flow

```text
Preact screens and reusable controls
                │ user actions
                ▼
Shared state and actions ───────► Preference storage
       │           ▲              (allowlisted fields only)
       │ commands  │ events
       ▼           │
Typed device interface
       ├── Simulator (first release)
       └── Web Bluetooth adapter (future)
```

When a user selects an expression, the library updates shared state. The preview redraws and the simulator handles the selection. Future BLE code can implement the same device interface.

For future hardware work, keep the chooser in the foreground page and initiate it from a user gesture. Check the [Chrome Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth) and [MDN API reference](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API) against the target hardware before connecting. Review V2 and V4 capabilities, including V4 fan support, against the repository protocol. Do not add extra simulated models in this release.

## Restart and update rules

Save custom palettes, UI preferences, control layout and visibility, and microphone sensitivity in localStorage. Save committed changes as they happen so automatic updates preserve them. Reset connections, readings, animations and live control values on launch.

| State | After restart or automatic update |
| --- | --- |
| Custom palettes, UI preferences, control order and visibility | Restore saved values |
| Microphone sensitivity | Restore saved setting |
| Connection, readings, busy state and timers | Reset |
| Expression, brightness, active colors and live controls | Reset to mockup defaults |
| Navigation | Return to pairing |

Verify that a saved palette and layout survive a manual reload and an automatic update. Both should return to the pairing screen with no active device.

“Continue offline” skips device pairing. PWA offline startup is a separate requirement that allows a cached installation to open with no server available. The demo action “Offer an update” retains the mockup’s manual refresh button. A real service worker update does not wait for that button. Automatic reload can interrupt a session, including a future live BLE connection.

## Implementation milestones

Proposed implementation for the local simulator. Each milestone ends with a check that can run before the next one begins.

### 1. Establish the reference and isolate the build

Keep `mockups/nothing-mockup.html` unchanged. Record its screen states, transitions, control ranges, animation timing and assets before porting. Use identical fonts, viewport, pixel ratio and motion settings for each comparison.

Create `app/` with its own package manifest, lockfile, strict TypeScript config, Vite config, index and README. Use npm scripts for dev, typecheck, lint, test, test:e2e, build and preview. Verify the installed toolchain before setup.

Use [Preact](https://preactjs.com/guide/v10/getting-started/), [Tailwind’s Vite plugin](https://tailwindcss.com/docs/installation/using-vite) and [Vite static builds](https://vite.dev/guide/static-deploy). Keep generated output in `app/dist/`. Use a dedicated localhost port for preview and a different port for development.

Stage production files separately in the existing Pages workflow and omit `app/`. Check the staged file list against the current site, including CNAME, root service worker and assets. Run the existing viseme tests. Do not deploy the preview.

**Pass when** a clean install builds a static page, the existing tests pass and the production artifact contains no preview files.

### 2. Build one complete interaction

Start with the pairing splash, Continue offline, face preview and expression selection. Trace one selection from the library through state to the face. Compare the same action after simulated pairing.

**UI ownership.** `src/app.tsx` composes features. `src/components/ui/` holds reusable buttons, range inputs, dialogs and segmented controls. `src/components/layout/` owns the header and panel layout. Features pass typed values and callbacks to controls.

**State ownership.** Use component hooks for temporary UI state. Use [Preact Signals](https://preactjs.com/guide/v10/signals/) for shared session and preference state. Derive labels and disabled states from one source. Keep animation frames out of shared state.

**Device boundary.** `src/device/types.ts` defines the commands and events used by the mockup. `simulator.ts` owns pairing timers, simulated telemetry, capability flags and write results. Inject the simulator at startup. Views call actions, never browser BLE or microphone APIs.

**Example.** Selecting an eye updates the preview locally. A connected session also simulates the write. Reproduce the mockup’s 450 ms busy timer and one-shot failure notice. A disconnected session skips the write. Test failure recovery with a second change.

**Pass when** both entry paths and the first selection work without permissions. Verify simulated timing with fake timers and compare the rendered preview with the reference.

### 3. Complete the visual system and feature screens

**Styles and assets.** Put shared colors, radii, type scales and spacing in `src/styles/`. Use Tailwind for layout and reusable utilities. Keep precise gradients, masks, keyframes and breakpoint rules in scoped CSS. Bundle Doto, Space Grotesk, Space Mono and the local face artwork. Preserve license files.

**Feature folders.** Under `src/features/`, pairing owns the LED splash and console. Dashboard owns status and quick controls. Library owns expression tiles and shuffle. Preview owns the face, gestures and animated effects. Settings owns navigation and its five panels.

**Settings.** Cover Display & colors, Lip sync, Motion & gestures, Cooling fan and Device information. Include palette editing, microphone samples, gate controls, motion graphs and diagnostics. Match browser Back behavior for list and detail views.

**Demo controls.** Match connection loss, reconnect, failed changes, fan and face-size availability, and the simulated update. Hiding fan support must also remove Cooling from navigation. Keep the mockup’s simulated update button independent of real PWA updates.

**Conventions.** Use PascalCase components, camelCase functions and `use` prefixes for hooks. Keep code beside its feature until shared. Prefer native controls, accessible names, visible focus, dialog focus return and reduced motion. Dispose timers, observers and animation frames on unmount.

**Pass when** every reference action has a matching outcome. Compare 360×800, 390×844, 768×1024 and 1440×900 screenshots. Check both sides of the 500, 760, 820 and 1020 px breakpoints. Review sticky regions, scrolling, keyboard access and touch dragging.

### 4. Preserve preferences across restarts

Use a versioned, app-specific localStorage key. Allow only custom palettes, UI preferences, control order and visibility, and microphone sensitivity. Validate fields and ranges. Ignore invalid data and use in-memory defaults if storage is unavailable.

Save committed changes immediately. Keep simulated connection, expression, device levels, readings, timers and navigation in memory. Reset to pairing on launch. Test missing, malformed and unavailable storage in Vitest.

**Pass when** a saved palette and layout survive a restart while the previous connection and live levels reset.

### 5. Install and update the PWA

Use vite-plugin-pwa with generated precaching, a standalone manifest, stable app identity, local icons including maskable artwork, and local startup assets. Disable the service worker during development. Inspect the generated precache for missing or oversized files.

Use [automatic reload](https://vite-pwa-org.netlify.app/guide/auto-update) with client registration. Check for updates on launch and when returning to the app. Activate detected updates as soon as ready. Reload open clients once without prompting. Keep the existing controller’s worker and caches untouched.

**Pass when** a production preview installs, reopens with the server stopped and supports simulated pairing offline. Serve a second build at the same origin. Verify two windows update without a loop, saved preferences survive and the new version launches offline.

### 6. Verify and hand off

Use Vitest for state transitions and storage. Use Playwright for Chromium flows and visual checks. Freeze simulated time and randomness in tests only. Compare against the original HTML before accepting baselines. Check motion separately at normal speed.

Run desktop Chrome and Edge checks. Use [USB port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/) for Android Chrome on localhost. Record actual device results separately from emulation. Flag any unavailable hardware checks.

Document Windows setup, scripts, folder ownership, how to add a control, how to test updates and where a future BLE adapter belongs. Record known visual differences and unresolved test failures. Keep live BLE and microphone integration outside this release.

## Acceptance checklist

| Reference viewport | Dimensions in CSS pixels |
| --- | --- |
| Small mobile | 360 × 800 |
| Mobile | 390 × 844 |
| Tablet | 768 × 1024 |
| Desktop | 1440 × 900 |

Test the production build on localhost with the development service worker disabled. Install the app, stop the local server and reopen the simulator. Verify pairing and “Continue offline” both work. Use [Chrome USB port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/) for local Android testing. Serve a second build on the same origin and verify that two open windows reload without a prompt and the new build works offline. Follow the [Vite PWA automatic reload guide](https://vite-pwa-org.netlify.app/guide/auto-update).

- [ ] Clean install, type checking, linting, unit tests, browser tests and static build pass.
- [ ] The existing controller and its tests still work. The [Pages workflow](.github/workflows/deploy.yml) excludes the preview from its upload.
- [ ] Compare the splash, connected and offline dashboard, expression library, dialogs and settings at the reference sizes. Verify fonts, spacing, colors, artwork, sticky regions and transitions.
- [ ] Check keyboard, touch, reduced motion, browser Back and responsive changes in desktop Chrome, Edge and Android Chrome.
- [ ] Verify simulated controls and error paths without real device or microphone access.
- [ ] Verify preference persistence, invalid storage recovery and reset of transient state.
- [ ] Verify installation, offline restart, automatic reload in two windows and offline access to the updated version.
- [ ] Record evidence, remaining differences and any untested physical devices in the handoff.

The first release is complete when these checks pass and the local PWA matches the reference within the agreed scope. Live hardware integration is a separate phase.

## Planning references

- [Project brief](https://chatgpt.com/space/page_5b06f5ad85ac8191a72d502157ffb31c)
- [Implementation and test plan](https://chatgpt.com/space/page_41c5bcd2848881918799e254f132325b)
