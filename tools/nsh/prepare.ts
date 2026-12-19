import config from '../../native-shell/nsh.json';
import { mkdirSync } from 'node:fs';
import { getI18n } from '../../src/i18n';
import { messages } from '../../src/messages';
import { social } from '../../src/friendsMessages';
import { characterPalettes } from '../../src/character-palettes';
import { dailyGoals, defaultLayout, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';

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
  `import type {State,Change,Goals,Activity,Board} from '../state';
export type FriendsReply = Board | {failure:string;signedIn?:boolean} | {signedOut:true} | {cancelled:true} | {code:string} | {name:string} | {ok:true};
type Transport = (id:string,value?:object)=>Promise<FriendsReply>;
export declare function runFriends(call:Transport,id:string,value:string,activity:Activity):Promise<FriendsReply>;
export declare function reportActivity(call:Transport,activity:Activity):Promise<{signedOut:true}|undefined>;
export declare function friendInviteLink(code:string):string;
export declare function calculateStudy(input:unknown):Activity;
export declare function runUpdater(request:unknown):object;
export declare function validGoal(value:string):boolean;
export declare function saveGoals(input:Goals,write:(value:Goals)=>Promise<void>):Promise<Goals>;
export declare function updateWidgetSettings(input:unknown,write:(patch:unknown)=>Promise<unknown>):Promise<{theme:string;transparency:number}>;
export declare function watchReleases(check:()=>void,refresh:()=>void):{active(value:boolean):void;stop():void};
export declare function start(initial:State,render:(value:State)=>void):{change(patch:Change):void;saved(previous?:Goals):void;back():void;stop():void};`,
);
function labels(locale: 'en' | 'ru') {
  const i18n = getI18n(locale);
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
  const i18n = getI18n(locale);
  const values = { count: '{count}', reviews: '{reviews}', learned: '{learned}' };
  return Object.fromEntries(
    Object.entries(messages)
      .filter(([id, message]) => id.startsWith('widget') || !message.message?.includes('{'))
      .map(([id, message]) => [id, i18n.t(message.id, values)]),
  );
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
