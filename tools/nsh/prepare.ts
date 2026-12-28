import { widgetCatalog } from '../../src/widgetCatalog';
import config from '../../native-shell/nsh.json';
import { mkdirSync } from 'node:fs';
import { characterPalettes } from '../../src/character-palettes';
import { dailyGoals, defaultLayout, studyPolicy, widgetLayouts } from '../../src/studyPolicy';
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
await bundle('src/i18n.ts', 'i18n.js');
await Bun.write(dir + '/i18n.d.ts', "export * from '../../src/i18n';\n");

const data = `export const version = ${JSON.stringify(config.version)};
export const installedChannel: 'stable' | 'beta' = ${JSON.stringify(config.version.includes('-beta.') ? 'beta' : 'stable')};
export const bundledBuild = ${config.build};
export const historyWeeks = ${studyPolicy.historyWeeks};
export const rolloverHour = ${studyPolicy.rolloverHour};
export const dailyGoals = ${JSON.stringify(dailyGoals)};
export const defaultLayout = ${JSON.stringify(defaultLayout)};
export const widgetLayouts = ${JSON.stringify(widgetLayouts)};
export const characters = ${JSON.stringify(themes)};
export const themeIds = ${JSON.stringify(Object.keys(themes))} as const;
export const palettes = ${JSON.stringify(characterPalettes)};`;
await Bun.write(`${dir}/data.ts`, data);

await Bun.write('.nsh-build/assets/widgets.json', JSON.stringify(widgetCatalog));
await Bun.write('.nsh-build/assets/transport.json', JSON.stringify(transportPolicy));
