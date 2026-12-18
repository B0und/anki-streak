import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

const timers = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'setImmediate', 'clearImmediate'];
const timerMessage = 'Use Effect sleep, timeout or Schedule for owned work, or an XState delayed transition for actor state.';
const timerObjects = ['globalThis', 'global', 'window', 'self'];

export default defineConfig({
  ...cloudflare,
  rules: {
    ...cloudflare.rules,
    // Preserve the project's inline guards and mixed import and array type styles.
    curly: ['error', 'multi-line'],
    'import/consistent-type-specifier-style': 'off',
    'typescript/array-type': 'off',

    // Actor, Effect and Expo bridge APIs expose callbacks that can be detached.
    'typescript/unbound-method': 'off',
    'typescript/switch-exhaustiveness-check': 'error',
    '@typescript-eslint/ban-ts-comment': [
      'error',
      { 'ts-expect-error': 'allow-with-description', 'ts-ignore': true, 'ts-nocheck': true, minimumDescriptionLength: 12 },
    ],
    'xstate-effect/no-inline-effect': 'error',
    'repo-policy/no-hand-rolled-json': 'error',
    'repo-policy/prefer-bun-semver': 'error',
    'repo-policy/prefer-schema-json': 'error',
    'no-restricted-imports': [
      'error',
      { name: 'react', importNames: ['useState', 'useEffect'], message: 'Use an XState actor for app state and lifecycle.' },
      { patterns: [{ group: ['node:timers', 'node:timers/*', 'timers', 'timers/*'], message: timerMessage }] },
    ],
    'no-restricted-properties': [
      'error',
      { object: 'React', property: 'useState', message: 'Use an XState actor for app state.' },
      { object: 'React', property: 'useEffect', message: 'Use an XState actor for app lifecycle.' },
      ...timerObjects.flatMap((object) => timers.map((property) => ({ object, property, message: timerMessage }))),
    ],
    'no-restricted-globals': [
      'error',
      ...timers.map((name) => ({ name, message: timerMessage })),
    ],
  },
  overrides: [
    ...cloudflare.overrides ?? [],
    {
      files: ['scripts/check-*.ts'],
      globals: { Bun: 'readonly' },
      rules: { 'no-console': 'off' }, // Local check scripts report results on stdout.
    },
    {
      files: ['native-shell/**/*.tsx'],
      // NSH's compiler supplies If and Each to TSX without imports.
      rules: { 'react/jsx-no-undef': 'off' },
    },
    {
      files: ['**/*.test.ts', '**/*.test.tsx'],
      // Tests inspect raw emitted JSON directly.
      rules: { 'repo-policy/prefer-schema-json': 'off' },
    },
  ],
  ignorePatterns: [
    ...cloudflare.ignorePatterns ?? [],
    '.agents/skills/impeccable/**',
    // The vendored Gridlines browser tools retain their upstream source and CLI output.
    '.agents/skills/gridlines/audit.mjs',
    '.agents/skills/gridlines/probe.js',
    '.agent_sources/**',
    'scripts/.widget-check-*/**',
    'src/locales/*/messages.ts',
    'android/**',
    'native-shell/.nsh/**',
    'native-shell/generated/**',
    'host/build/**',
    '.nsh-build/**',
    'ios/**',
  ],
  jsPlugins: [
    ...cloudflare.jsPlugins ?? [],
    { name: 'xstate-effect', specifier: '@xstate/effect/oxlint' },
    { name: 'repo-policy', specifier: './tools/oxlint/index.mts' },
  ],
});
