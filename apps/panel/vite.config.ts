/// <reference types="vitest/config" />
// Vite (dev server + build) and Vitest config of the customer panel.
// In dev the browser talks only to Vite on :8081; Vite proxies /api to the
// NestJS api, so requests are same-origin exactly like behind nginx in Docker.
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 8081,
    // Listen on 0.0.0.0 so the dev server is reachable from outside a container.
    host: true,
    // Bind mounts from Windows/macOS do not deliver file events into Docker;
    // docker-compose.dev.yml turns polling on.
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      // SSE (/api/v1/servers/stream) streams through this proxy as well.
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
