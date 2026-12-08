// Same dual ESM/CJS build as @minicloud/contracts. contracts stays external:
// it is a dependency, not something to inline into this bundle.
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
});
