import { widgetCopy } from './widgetLayout';
import { setupI18n } from '@lingui/core';
import { messages as en } from './locales/en/widget';
import { messages as ru } from './locales/ru/widget';
import { widgetMessages } from './widgetMessages';
import { characterPalettes } from './character-palettes';
import { themes } from './themes';

function widgetLabels(locale: 'en' | 'ru') {
  const i18n = setupI18n({ locale, messages: { en, ru } });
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
export const widgetCatalog = {
  themes: widgetThemes,
  en: widgetLabels('en'),
  ru: widgetLabels('ru'),
};
