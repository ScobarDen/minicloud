// Конфиг сборки @minicloud/contracts. Пакет собирается дважды: ESM для
// фронтендов на Vite/Nuxt и CommonJS для приложений на NestJS (Nest и Jest
// работают на CommonJS). Нужный файл выбирает карта "exports" в package.json.
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
});
