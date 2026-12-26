import { themes } from '../src/themes';
import { widgetLayout } from '../src/widgetLayout';
import { dailyGoals, studyPolicy, widgetLayouts } from '../src/studyPolicy';
import policy from '../crates/streak-core/policy.json';
import { widgetCatalog as widgets } from '../src/widgetCatalog';
import { characterPalettes } from '../src/character-palettes';
import { desktopMessages } from '../src/desktopMessages';
import { locales, type Language } from '../src/i18n';

function labels(language: Language) {
  return {
    ...widgets[language],
    ...Object.fromEntries(Object.entries(desktopMessages).map(([key, message]) => [key, locales[language]._(message)])),
  };
}

await Bun.write('desktop/build/catalog.json', JSON.stringify({
  palettes: characterPalettes, themes: widgets.themes, en: labels('en'), ru: labels('ru'),
  policy, studyPolicy, characters: themes, widgetLayout, dailyGoals, layouts: widgetLayouts,
}));
