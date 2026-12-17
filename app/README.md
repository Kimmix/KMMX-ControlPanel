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
| `npm run test:e2e` | Build, start the preview, run Playwright (Chromium) tests in `tests/` |

Both ports are fixed (`strictPort`); stop whatever holds them if a server refuses to start. The build uses a relative base, so `dist/` works from any path.
