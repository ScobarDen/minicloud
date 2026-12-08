// Jest config for api unit tests (*.spec.ts next to the code). e2e tests live
// in test/ and use test/jest-e2e.json. ts-jest compiles TypeScript on the fly
// with the same tsconfig, so decorators and metadata work like in `nest build`.
/** @type {import('jest').Config} */
module.exports = {
  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
};
