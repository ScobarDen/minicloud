// Jest config for worker unit tests (*.spec.ts next to the code). ts-jest
// compiles TypeScript on the fly with the same tsconfig as the build, so
// decorators and metadata behave exactly like in `nest build`.
/** @type {import('jest').Config} */
module.exports = {
  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
};
