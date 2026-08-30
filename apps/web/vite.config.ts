import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
});
