// Renders the install icons in public/icons/ from public/favicon.png (the mockup's favicon) on the
// --base colour, with Playwright's Chromium. Run once after changing the artwork: node scripts/make-icons.mjs
/* global Image, OffscreenCanvas, document -- inside page.evaluate */
import { chromium } from '@playwright/test';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const source = 'data:image/png;base64,' + readFileSync(app + 'public/favicon.png').toString('base64');
const BASE = '#101014';
// Share of the side the mark's bounding box may take. Maskable icons keep it inside the central
// 80% safe circle: a box of 0.5 has a half-diagonal of 0.35 < 0.4.
const icons = [
  { file: 'icon-192.png', size: 192, fill: 0.72 },
  { file: 'icon-512.png', size: 512, fill: 0.72 },
  { file: 'icon-maskable-512.png', size: 512, fill: 0.5 },
  { file: 'apple-touch-icon.png', size: 180, fill: 0.66 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { file, size, fill } of icons) {
  const dataUrl = await page.evaluate(async ({ source, size, fill, base }) => {
    const img = new Image();
    img.src = source;
    await img.decode();
    // Bounding box of the visible mark (alpha above 8), so the glow is part of the artwork.
    const probe = new OffscreenCanvas(img.width, img.height).getContext('2d');
    probe.drawImage(img, 0, 0);
    const { data } = probe.getImageData(0, 0, img.width, img.height);
    let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      if (data[(y * img.width + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const scale = (size * fill) / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x0, y0, w, h, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale);
    return canvas.toDataURL('image/png');
  }, { source, size, fill, base: BASE });
  writeFileSync(app + 'public/icons/' + file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('public/icons/' + file);
}
await browser.close();
