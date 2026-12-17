import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Relative asset URLs, so the build works from any path.
  base: './',
  plugins: [preact(), tailwindcss()],
  server: { host: 'localhost', port: 5183, strictPort: true },
  preview: { host: 'localhost', port: 4183, strictPort: true },
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
