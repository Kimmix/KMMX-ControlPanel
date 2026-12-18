import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

/** Visible as <html data-build>; tests set KMMX_BUILD to tell two builds apart. */
const BUILD = process.env.KMMX_BUILD ?? new Date().toISOString();
/** The footer's release: package.json's version and the day of the build (UTC, as the deploy runner's clock). */
const VERSION = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;
const BUILD_DATE = new Date().toISOString().slice(0, 10);
/** From src/styles/tokens.css (--base). */
const BASE_COLOR = '#101014';

export default defineConfig({
  // Relative asset URLs, so the build works from any path.
  base: './',
  define: { __APP_BUILD__: JSON.stringify(BUILD), __APP_VERSION__: JSON.stringify(VERSION), __APP_BUILD_DATE__: JSON.stringify(BUILD_DATE) },
  plugins: [
    preact(),
    tailwindcss(),
    VitePWA({
      // src/pwa.ts registers the worker itself and reloads open windows once a new one takes over.
      injectRegister: false,
      registerType: 'autoUpdate',
      strategies: 'generateSW',
      // No service worker on the dev server.
      devOptions: { enabled: false },
      // The glob below already lists the icons; the plugin adds manifest.webmanifest itself.
      includeManifestIcons: false,
      manifest: {
        // Same identity as the previous controller (its id was its start_url, "/"), so existing installs update in place.
        id: '/',
        name: 'KMMX Control Panel',
        short_name: 'KMMX Panel',
        description: 'KMMX face panel controller over Web Bluetooth, with a demo mode.',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: BASE_COLOR,
        background_color: BASE_COLOR,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Own cache names ("kmmx-panel-precache-v2-…"), so cleanup never touches the root controller's caches.
        cacheId: 'kmmx-panel',
        // Everything offline startup needs: HTML, JS, CSS, fonts, icons, favicons and the maker GIF.
        // The licence texts stay online only.
        globPatterns: ['**/*.{html,js,css,ttf,png,gif}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  // Listen on all interfaces so a phone on the LAN can open the dev server.
  server: { host: true, port: 5183, strictPort: true },
  preview: { host: 'localhost', port: 4183, strictPort: true },
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
