// Конфиг Jest для unit-тестов воркера (*.spec.ts рядом с кодом). ts-jest
// компилирует TypeScript на лету с тем же tsconfig, что и сборка, поэтому
// декораторы и метаданные ведут себя ровно так же, как в `nest build`.
/** @type {import('jest').Config} */
module.exports = {
  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
};
