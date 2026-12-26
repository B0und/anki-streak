import { themes } from '../src/themes';
import { widgetLayout } from '../src/widgetLayout';
import { dailyGoals, studyPolicy, widgetLayouts } from '../src/studyPolicy';
import policy from '../crates/streak-core/policy.json';
import { widgetCatalog as widgets } from '../src/widgetCatalog';
import { characterPalettes } from '../src/character-palettes';
import { desktopMessages } from '../src/desktopMessages';
import { setupI18n } from '@lingui/core';
import { messages as en } from '../src/locales/en/desktop';
import { messages as ru } from '../src/locales/ru/desktop';
import { agentPolicy, previewSample } from '../src/agentPolicy';
import metadata from '../native-shell/nsh.json';

function labels(language: 'en' | 'ru') {
  const i18n = setupI18n({ locale: language, messages: { en, ru } });
  return {
    ...widgets[language],
    ...Object.fromEntries(Object.entries(desktopMessages).map(([key, message]) => [key, i18n._(message)])),
  };
}

await Bun.write('desktop/build/catalog.json', JSON.stringify({
  palettes: characterPalettes, themes: widgets.themes, en: labels('en'), ru: labels('ru'),
  version: metadata.version, agentPolicy, previewSample, policy, studyPolicy, characters: themes, widgetLayout, dailyGoals, layouts: widgetLayouts,
}));
