# KMMX Control Panel app (preview)

Preact + TypeScript + Tailwind rebuild of [`mockups/nothing-mockup.html`](../mockups/nothing-mockup.html), following [`KMMX-PWA-PLAN.md`](../KMMX-PWA-PLAN.md). It runs locally only: the GitHub Pages workflow leaves `app/` out of the deployed site. The root controller (`../index.html`, `../src`, `../sw.js`) is unchanged.

The mockup's screens, ranges, timings, breakpoints and assets are recorded in [`docs/REFERENCE.md`](docs/REFERENCE.md).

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
| `npm run dev` | Dev server at http://localhost:5183 |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint (flat config, typescript-eslint) |
| `npm test` | Vitest unit tests (`src/**/*.test.ts(x)`) |
| `npm run build` | Type check, then static build to `dist/` |
| `npm run preview` | Serve `dist/` at http://localhost:4183 |
| `npm run test:e2e` | Build, start the preview, run Playwright (Chromium) tests in `tests/`. Also serves the repository root on port 4184 so the mockup can be screenshotted next to the app; comparison images land in `test-results/visual/` |

Both ports are fixed (`strictPort`); stop whatever holds them if a server refuses to start. The build uses a relative base, so `dist/` works from any path.

## Structure

| Folder | Owns |
| --- | --- |
| `src/app.tsx` | Composes the features; splash, panel boot, body state classes, history and Settings transitions |
| `src/components/ui/` | Shared controls: dot icons, wordmark, sliding toggle, switch track, option button, dialog, notice |
| `src/components/layout/` | Header, page column, face-page grid, imprint |
| `src/features/<name>/` | Feature components with their scoped CSS modules (pairing, dashboard, preview, library, connection dialogs, settings) |
| `src/device/` | `types.ts` (commands and events) and `simulator.ts` (pairing timers, telemetry, capabilities, write results) |
| `src/state/` | Session signals and actions (`createSession(device)`; views call these, never the device), navigation and history levels (`navigation.ts`), quick-tile layout and custom palettes (`preferences.ts`), lip-sync scoring (`lipSync.ts`) |
| `src/styles/` | Tokens, fonts, global base rules and shared animations |
| `src/assets/` | Face artwork, dot icons and wordmark bitmaps (extracted from the mockup) |
| `public/fonts/` | Doto, Space Grotesk and Space Mono with their OFL licences |

`src/main.tsx` creates the simulator and injects it into the session at startup.
