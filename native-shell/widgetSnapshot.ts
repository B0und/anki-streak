import { dailyGoals } from './generated/data';
import type { State, Bounds, Activity } from './state';

const example: Activity = {
  kind: 'ready',
  today: 200,
  newToday: 2,
  dueReviews: 7,
  streak: 20,
  dailyReviewed: 112,
  dailyLearned: 12,
  history: { counts: Array.from({ length: 119 }, () => 1), todayRow: 4 },
};

export function widgetSnapshot(
  state: State,
  bounds: Bounds,
  theme: string,
  layout: string,
  opacity?: number,
  palette = theme,
) {
  const picker = state.page === 'layouts';
  const activity = picker && state.activity.kind !== 'ready' ? example : state.activity;
  const { prefs } = state;
  return {
    layout,
    size: bounds.size,
    width: bounds.width,
    height: bounds.height,
    theme,
    palette,
    language: prefs.language === 'ru' || (prefs.language !== 'en' && state.ru) ? 'ru' : 'en',
    reviewTarget: prefs.reviewTarget || dailyGoals.reviewTarget,
    newTarget: prefs.newTarget || dailyGoals.newTarget,
    opacity: String(opacity ?? prefs.transparency ?? 0),
    happy: !!activity.today !== (!picker && state.flip),
    activity,
  };
}
