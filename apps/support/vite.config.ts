// Конфигурация Vite + Vitest для консоли поддержки. В dev сервер Vite проксирует
// /api в api (localhost:3000 или http://api:3000 внутри docker compose), поэтому
// браузер общается с одним origin и CORS не нужен — точно как за nginx в production.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8082,
    host: true,
    // Bind mounts из Windows/macOS в Docker не доставляют события файловой
    // системы, поэтому docker-compose.dev.yml переключает на polling.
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
