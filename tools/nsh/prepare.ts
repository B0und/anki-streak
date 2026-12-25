import { widgetCopy } from '../../src/widgetLayout';
import config from '../../native-shell/nsh.json';
import { mkdirSync } from 'node:fs';
import { locales } from '../../src/i18n';
import { messages } from '../../src/messages';
import { social } from '../../src/friendsMessages';
import { characterPalettes } from '../../src/character-palettes';
import { dailyGoals, defaultLayout, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';
import { transportPolicy } from '../../src/transport';

const dir = 'native-shell/generated';
mkdirSync(dir, { recursive: true });
const result = await Bun.build({
  entrypoints: ['src/shellState.ts'],
  target: 'browser',
  format: 'esm',
  minify: true,
  external: ['nsh/updater'],
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (!result.success || !result.outputs[0]) throw new AggregateError(result.logs);
await Bun.write(dir + '/actor.js', result.outputs[0]);
await Bun.write(
  dir + '/actor.d.ts',
  "export * from '../../src/shellState';\nexport type { FriendsReply } from '../../src/friendsClient';\n",
);
function labels(locale: 'en' | 'ru') {
  const i18n = locales[locale];
  return {
    ...Object.fromEntries(
      Object.entries({ ...messages, ...social }).flatMap(([key, message]) =>
        message.message?.includes('plural')
          ? []
          : [
              [
                key,
                i18n.t(
                  message.id,
                  Object.fromEntries(
                    Array.from(
                      (message.message ?? '').matchAll(/\{(\w+)\}/g),
                      (match) => [match[1] ?? '', match[0]] as const,
                    ),
                  ),
                ),
              ],
            ],
      ),
    ),
    historyWeeks: i18n.t(messages.historyWeeks.id, { count: 17 }),
    onboardingSkip: i18n.t('onboardingSkip'),
  };
}
await Bun.write(
  dir + '/data.ts',
  `export const labels:Record<string,Record<string,string>> = ${JSON.stringify({ en: labels('en'), ru: labels('ru') })};
export const version = ${JSON.stringify(config.version)};
export const installedChannel: 'stable' | 'beta' = ${JSON.stringify(config.version.includes('-beta.') ? 'beta' : 'stable')};
export const bundledBuild = ${config.build};
export const dailyGoals = ${JSON.stringify(dailyGoals)};
export const defaultLayout = ${JSON.stringify(defaultLayout)};
export const widgetLayouts = ${JSON.stringify(widgetLayouts)};
export const characters = ${JSON.stringify(themes)};
export const themeIds = ${JSON.stringify(Object.keys(themes))} as const;
export const palettes = ${JSON.stringify(characterPalettes)};`,
);

// Both Android widget surfaces use the app's original palettes, portrait ratios and translations.
function widgetLabels(locale: 'en' | 'ru') {
  const i18n = locales[locale];
  const values = { count: '{count}', reviews: '{reviews}', learned: '{learned}' };
  const text = (id: keyof typeof messages) => i18n.t(messages[id].id, values);
  const summary = Object.fromEntries(Object.entries(widgetCopy.summary).map(([mode, [caption, secondary, field]]) =>
    [mode, { caption: text(caption), secondary: text(secondary).replace('{count}', `{${field}}`) }],
  ));
  const status = Object.fromEntries(Object.entries(widgetCopy.status).map(([kind, id]) => [kind, text(id)]));
  const labels = Object.fromEntries(
    Object.entries(messages)
      .filter(([id, message]) => id.startsWith('widget') || !message.message?.includes('{'))
      .map(([id, message]) => [id, i18n.t(message.id, values)]),
  );
  return {
    ...labels, summary, status, statusDefault: text(widgetCopy.statusDefault),
    weekdays: widgetCopy.weekdays.map(text), pulseLabels: widgetCopy.pulse.map(([id]) => text(id)),
  };
}
const widgetThemes = Object.fromEntries(
  Object.entries(characterPalettes).map(([id, palette]) => [
    id,
    { ...palette.widget, aspect: Object.entries(themes).find(([key]) => key === id)?.[1].portraitAspect },
  ]),
);
await Bun.write(
  '.nsh-build/assets/widgets.json',
  JSON.stringify({
    themes: widgetThemes,
    en: widgetLabels('en'),
    ru: widgetLabels('ru'),
  }),
);
await Bun.write('.nsh-build/assets/transport.json', JSON.stringify(transportPolicy));
