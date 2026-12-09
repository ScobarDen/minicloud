// Та же двойная сборка ESM/CJS, что и у @minicloud/contracts. contracts остаётся
// external: это зависимость, а не то, что нужно встраивать в этот бандл.
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
});
