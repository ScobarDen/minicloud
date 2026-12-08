// Vitest config for the site: only pure utils are tested, so a plain Node
// environment is enough and @nuxt/test-utils is not needed.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['utils/**/*.test.ts'],
    environment: 'node',
  },
});
