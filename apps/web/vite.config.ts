import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { serviceWorker } from './sw-plugin.ts';

// In development the API runs on :3000 (npm run dev:server); same-origin via proxy,
// so the session cookie and CSRF origin check behave like production.
export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/auth': 'http://localhost:3000',
    },
  },
  // The 3D view (three.js) is one lazy chunk of about 600 kB; the core app stays far below.
  build: { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 700 },
  test: { environment: 'jsdom', exclude: ['e2e/**', 'node_modules/**', 'dist/**'] },
});
