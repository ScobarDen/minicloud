// Конфиг Vitest для сайта: тестируются только чистые утилиты, поэтому хватает
// обычного окружения Node, и @nuxt/test-utils не нужен.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['utils/**/*.test.ts'],
    environment: 'node',
  },
});
