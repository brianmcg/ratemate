import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    // apps/api's CORS_ORIGINS defaults to http://localhost:3000, not Vite's own
    // default of 5173. strictPort so a silent fallback can't break CORS quietly.
    port: 3000,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    // e2e/ is Playwright's tree, run through `test:e2e` — Vitest must not also collect it.
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // No test files exist yet — this is scaffolding. Drop this once the first
    // one lands, so a suite that goes silently empty again starts failing CI.
    passWithNoTests: true,
  },
});
