/// <reference types="vitest/config" />
// Конфигурация Vite (dev-сервер + сборка) и Vitest для клиентской панели.
// В dev браузер общается только с Vite на :8081; Vite проксирует /api в NestJS
// api, поэтому запросы идут в тот же origin, точно как за nginx в Docker.
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 8081,
    // Слушаем 0.0.0.0, чтобы dev-сервер был доступен снаружи контейнера.
    host: true,
    // Bind mounts из Windows/macOS не доставляют события файловой системы в
    // Docker; docker-compose.dev.yml включает polling.
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      // SSE (/api/v1/servers/stream) тоже идёт через этот прокси.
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
