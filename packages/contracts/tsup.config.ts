// Build config for @minicloud/contracts. The package is emitted twice:
// ESM for the Vite/Nuxt frontends and CommonJS for the NestJS apps (Nest and
// Jest run on CommonJS). The package.json "exports" map picks the right file.
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
});
