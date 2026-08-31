import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@tests': path.resolve(import.meta.dirname, './tests'),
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
    setupFiles: ['./tests/setup.ts'],
    css: true,
    // Scoped to tests/ (mirroring apps/api's own tests/ convention) rather than
    // the default **/*.test.* — Playwright's e2e/ tree is a separate runner and
    // must never be picked up here.
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
