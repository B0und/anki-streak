import { defineConfig } from '@lingui/cli';
import { formatter } from '@lingui/format-po';

export default defineConfig({
  sourceLocale: 'en',
  locales: ['en', 'ru'],
  catalogs: [{
    path: '<rootDir>/src/locales/{locale}/messages',
    include: ['src', 'native-shell'],
    exclude: ['src/desktopMessages.ts', 'src/widgetMessages.ts', 'src/locales/**', 'native-shell/generated/**', 'native-shell/.nsh/**'],
  }, {
    path: '<rootDir>/src/locales/{locale}/widget',
    include: ['src/widgetMessages.ts'],
  }, {
    path: '<rootDir>/src/locales/{locale}/desktop',
    include: ['src/desktopMessages.ts'],
  }],
  compileNamespace: 'ts',
  format: formatter({ lineNumbers: false }),
  experimental: { runtimeMacro: true },
});
