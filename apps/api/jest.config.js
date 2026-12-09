// Конфиг Jest для unit-тестов api (*.spec.ts рядом с кодом). e2e-тесты лежат
// в test/ и используют test/jest-e2e.json. ts-jest компилирует TypeScript на лету
// с тем же tsconfig, поэтому декораторы и метаданные работают как в `nest build`.
/** @type {import('jest').Config} */
module.exports = {
  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
};
