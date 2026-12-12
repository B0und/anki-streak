import { mkdirSync } from 'node:fs';
import { getI18n } from '../src/i18n';
import { messages } from '../src/messages';
import { social } from '../src/friendsMessages';
import { characterPalettes } from '../src/character-palettes';
import { themes } from '../src/themes';

const dir = 'native-shell/generated';
mkdirSync(dir, { recursive: true });
const result = await Bun.build({
  entrypoints: ['src/shellState.ts'],
  target: 'browser',
  format: 'esm',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (!result.success || !result.outputs[0]) throw new AggregateError(result.logs);
await Bun.write(dir + '/actor.js', result.outputs[0]);
await Bun.write(
  dir + '/actor.d.ts',
  `import type {State,Change} from '../state';
export declare function start(initial:State,render:(value:State)=>void):{change(patch:Change):void;back():void;stop():void};`,
);
function labels(locale: 'en' | 'ru') {
  const i18n = getI18n(locale);
  return Object.fromEntries(
    Object.entries({ ...messages, ...social }).flatMap(([key, message]) =>
      message.message?.includes('{') ? [] : [[key, i18n.t(message)]],
    ),
  );
}
await Bun.write(
  dir + '/data.ts',
  `export const labels:Record<string,Record<string,string>> = ${JSON.stringify({ en: labels('en'), ru: labels('ru') })};
export const characters = ${JSON.stringify(themes)};
export const themeIds = ${JSON.stringify(Object.keys(themes))} as const;
export const palettes = ${JSON.stringify(characterPalettes)};`,
);
