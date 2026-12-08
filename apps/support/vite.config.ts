// Vite + Vitest config of the support console. In dev the Vite server proxies
// /api to the api (localhost:3000, or http://api:3000 inside docker compose),
// so the browser talks to one origin and needs no CORS, exactly like behind
// nginx in production.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8082,
    host: true,
    // Bind mounts from Windows/macOS into Docker do not deliver file events,
    // so docker-compose.dev.yml switches to polling.
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
  },
});
