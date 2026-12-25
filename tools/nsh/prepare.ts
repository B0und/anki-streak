import { widgetCopy } from '../../src/widgetLayout';
import config from '../../native-shell/nsh.json';
import { mkdirSync } from 'node:fs';
import { locales } from '../../src/i18n';
import { widgetMessages } from '../../src/widgetMessages';
import { characterPalettes } from '../../src/character-palettes';
import { dailyGoals, defaultLayout, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';
import { transportPolicy } from '../../src/transport';

const dir = 'native-shell/generated';
mkdirSync(dir, { recursive: true });

async function bundle(entrypoint: string, outfile: string) {
  const result = await Bun.build({
    entrypoints: [entrypoint],
    target: 'browser',
    format: 'esm',
    minify: true,
    external: ['nsh/updater'],
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  if (!result.success || !result.outputs[0]) throw new AggregateError(result.logs);
  await Bun.write(`${dir}/${outfile}`, result.outputs[0]);
}

await bundle('src/shellState.ts', 'actor.js');
await Bun.write(
  dir + '/actor.d.ts',
  "export * from '../../src/shellState';\nexport type { FriendsReply } from '../../src/friendsClient';\n",
);

// NSH resolves imports from `@lingui/core/runtime-macro` through the alias in
// nsh.json. Bundle Lingui's official runtime macros and i18n instance into the
// app so callsites keep the documented macro syntax without npm packages at run time.
await bundle('tools/nsh/runtimeMacro.ts', 'runtime-macro.js');
await writeDeclarations('runtime-macro.d.ts', `export interface MessageDescriptor {
  id: string;
  comment?: string;
  message?: string;
  values?: Record<string, unknown>;
}
export declare function msg(literals: TemplateStringsArray, ...expressions: unknown[]): MessageDescriptor;
export declare function msg(descriptor: Record<string, unknown>): MessageDescriptor;
export declare function plural(value: unknown, options: Record<string, unknown>): MessageDescriptor;
export declare function select(value: unknown, options: Record<string, unknown>): MessageDescriptor;
export declare function selectOrdinal(value: unknown, options: Record<string, unknown>): MessageDescriptor;
export declare const defineMessage: typeof msg;
`);

await bundle('src/i18n.ts', 'i18n.js');
await writeDeclarations('i18n.d.ts', `export interface MessageDescriptor {
  id: string;
  comment?: string;
  message?: string;
  values?: Record<string, unknown>;
}
export interface I18nInstance {
  _(descriptor: MessageDescriptor): string;
  readonly locale: string;
}
export declare const locales: { en: I18nInstance; ru: I18nInstance };
export type Language = keyof typeof locales;
`);

async function writeDeclarations(name: string, source: string) {
  await Bun.write(`${dir}/${name}`, source);
}

const data = `export const version = ${JSON.stringify(config.version)};
export const installedChannel: 'stable' | 'beta' = ${JSON.stringify(config.version.includes('-beta.') ? 'beta' : 'stable')};
export const bundledBuild = ${config.build};
export const dailyGoals = ${JSON.stringify(dailyGoals)};
export const defaultLayout = ${JSON.stringify(defaultLayout)};
export const widgetLayouts = ${JSON.stringify(widgetLayouts)};
export const characters = ${JSON.stringify(themes)};
export const themeIds = ${JSON.stringify(Object.keys(themes))} as const;
export const palettes = ${JSON.stringify(characterPalettes)};`;
await Bun.write(`${dir}/data.ts`, data);

// Both Android widget surfaces use the app's original palettes, portrait ratios and translations.
function widgetLabels(locale: 'en' | 'ru') {
  const i18n = locales[locale];
  const text = (id: keyof typeof widgetMessages) => i18n._(widgetMessages[id]);
  const summary = Object.fromEntries(Object.entries(widgetCopy.summary).map(([mode, [caption, secondary, field]]) => [
    mode,
    {
      caption: text(caption),
      secondary: text(secondary).replaceAll('{count}', `{${field}}`),
    },
  ]));
  const status = Object.fromEntries(Object.entries(widgetCopy.status).map(([kind, id]) => [kind, text(id)]));
  const labels = Object.fromEntries(Object.entries(widgetMessages).map(([id, message]) => [id, i18n._(message)]));
  return {
    ...labels,
    summary,
    status,
    statusDefault: text(widgetCopy.statusDefault),
    weekdays: widgetCopy.weekdays.map(text),
    pulseLabels: widgetCopy.pulse.map(([id]) => text(id)),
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
