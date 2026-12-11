import { useActor } from '@xstate/react';

import { historyDays } from '../activity';
import { DashboardActorContext, useDashboard } from '../dashboardMachine';
import { messages } from '../messages';
import { getQuestTargets, widgetLayouts, widgetSizes, type WidgetLayout } from '../preferences';
import { themeOrder, themes } from '../themes';
import { widgetProps } from '../widgetDesign';
import { previewBounds, widgetSizeActor, type WidgetPreviewSize } from '../widgetSizeActor';
import type { Page, Row } from './model';
import { buttonRow, percentValue, section, text, type Actions } from './screen';
import type { Translate } from './studyPages';

const sampleStats = {
  today: 200, newToday: 2, dueReviews: 7, streak: 20, dailyReviewed: 112, dailyLearned: 12,
  history: { counts: Array.from({ length: historyDays }, () => 1), todayRow: 4 },
};

export function useWidgetPages(actions: Actions, _: Translate, openThemes: () => void, openLayouts: () => void) {
  const dashboard = useDashboard();
  const { send } = DashboardActorContext.useActorRef();
  const [selection, select] = useActor(widgetSizeActor, { input: {} });
  const { size, sizes, selectedWidgetId, flipMood } = selection.context;
  const candidates = sizes.filter((bounds) => bounds.size === size);
  const bounds = previewBounds(candidates, selectedWidgetId);
  const theme = themes[dashboard.themeId];
  const mood = flipMood ? dashboard.mood === 'happy' ? 'waiting' : 'happy' : dashboard.mood;
  const dimensions: Row = {
    id: 'widget.dimensions', kind: 'choices', options: widgetSizes.map((value) =>
      actions.button(`widget.size.${value}`, _(messages[value]), () => select({ type: 'select', size: value }), { selected: size === value })),
  };
  function sample(id: string, dimensions: WidgetPreviewSize, maxHeight: number, layout?: WidgetLayout): Row {
    const stats = dashboard.activity?.kind === 'ready' ? dashboard.activity : layout ? sampleStats : null;
    const props = widgetProps({
      stats, themeId: dashboard.themeId, language: dashboard.language, transparency: dashboard.transparency,
      layouts: layout ? { ...dashboard.layouts, [dimensions.size]: layout } : dashboard.layouts,
      targets: getQuestTargets(),
    });
    return { kind: 'widget', id, maxHeight, sample: {
      snapshot: JSON.stringify(props), width: dimensions.width, height: dimensions.height, mood: layout ? 'live' : mood,
    } };
  }
  const main: Page = { id: 'widget', title: _(messages.widget), sections: [
    section('character', [buttonRow(actions.button('widget.themes', _(messages.character), openThemes,
      { detail: theme.name, portrait: theme[dashboard.mood] }))]),
    section('widget', [
      buttonRow(actions.button('widget.pin', _(messages.addWidget), () => dashboard.runAndroidRequest('pin'),
        { primary: true, disabled: dashboard.requesting })),
      dimensions,
      ...(candidates.length > 1 ? [{
        id: 'pinned-sizes', kind: 'choices' as const, options: candidates.flatMap(({ widgetId, width, height }) =>
          widgetId === undefined ? [] : [actions.button(`widget.bounds.${widgetId}`, `${Math.round(width)} × ${Math.round(height)}`,
            () => select({ type: 'bounds', widgetId }), { selected: widgetId === bounds?.widgetId })]),
      }] : []),
      bounds ? sample('widget-preview', bounds, 168) : text('widget-unavailable', _(messages.previewUnavailable)),
      buttonRow(actions.button('widget.mood', _(messages.themePreview), () => select({ type: 'mood.flip' }),
        { detail: _(messages[mood === 'happy' ? 'happyMood' : 'waitingMood']) })),
      buttonRow(actions.button('widget.layouts', _(messages.layout), openLayouts, { detail: _(messages[dashboard.layouts[size]]) })),
      { kind: 'slider', id: actions.field('widget.transparency', percentValue, dashboard.changeTransparency),
        label: _(messages.transparency), value: dashboard.transparency },
    ], _(messages.homeWidgetPreview)),
  ] };
  const layouts: Page = { id: `layouts.${size}`, title: _(messages.widgetLayouts), sections: [
    section('size', [dimensions]),
    ...(bounds ? widgetLayouts[size].map((layout) => section(layout, [
      buttonRow(actions.button(`widget.layout.${layout}`, _(messages[layout]),
        () => send({ type: 'widget.layout', size, value: layout }), { selected: dashboard.layouts[size] === layout })),
      sample(`sample.${layout}`, bounds, 178, layout),
    ])) : [section('status', [text('widget-unavailable', _(messages.previewUnavailable))])]),
  ] };
  const themesPage: Page = { id: 'themes', title: _(messages.themes), sections: [
    section('themes', themeOrder.map((id) => {
      const current = themes[id];
      const selected = id === dashboard.themeId;
      return buttonRow(actions.button(`theme.${id}`, current.name, () => dashboard.selectTheme(id),
        { selected, detail: current.source, portrait: current[selected ? dashboard.mood : 'happy'] }));
    })),
  ] };
  return { main, layouts, themes: themesPage, resetMood() { select({ type: 'mood.reset' }); } };
}
