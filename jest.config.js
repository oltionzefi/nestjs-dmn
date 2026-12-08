// Node 24.9+ can load ESM packages in Jest directly. Older Node compiles them to
// CommonJS, which Nest 12 doesn't support, so Node 22 tests use Nest 11.
const [major, minor] = process.versions.node.split('.').map(Number);
const nativeEsm = major > 24 || (major === 24 && minor >= 9);

const ESM_PACKAGES = [
  'dmn-moddle',
  'feelin',
  'lezer-feel',
  '@lezer',
  'temporal-', // temporal-polyfill, temporal-utils, …
  'min-dash',
  'moddle',
  'moddle-xml',
  'saxen',
  'tiny-svg',
];
const ESM_NAMES = ESM_PACKAGES.join('|');

const swc = [
  '@swc/jest',
  {
    jsc: {
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
      target: 'es2022',
    },
    module: { type: 'commonjs' },
  },
];

module.exports = {
  testEnvironment: 'node',
  rootDir: '.',
  testRegex: '\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform: {
    [nativeEsm ? '^.+\\.ts$' : '^.+\\.[jt]sx?$']: swc,
  },
  ...(!nativeEsm && {
    transformIgnorePatterns: [
      // npm / yarn flat layout: skip node_modules except our ESM deps and the pnpm store.
      `node_modules/(?!\\.pnpm/|${ESM_NAMES})`,
      // pnpm strict layout: skip pnpm-store entries that aren't one of our ESM deps.
      `\\.pnpm/(?!.*(?:${ESM_NAMES}))`,
    ],
  }),
  collectCoverageFrom: ['src/**/*.ts'],
};
