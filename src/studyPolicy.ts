import policy from '../crates/streak-core/policy.json';

const ratedSearch = 'prop:rated';
const { averageDays, historyWeeks, rolloverHour } = policy;

export const studyPolicy = {
  preferenceKeys: [
    'milestone', 'reviewTarget', 'newTarget', 'streakTarget',
    'animate', 'notifications', 'lastCelebrationDay', 'lastNotificationDay',
  ],
  rolloverHour,
  historyWeeks,
  averageDays,
  dueSearch: 'is:due -is:suspended -is:buried',
  // Cards introduced in the average window, excluding the ones introduced today.
  introducedSearch: `introduced:${averageDays + 1} -introduced:1`,
  newTodaySearch: 'introduced:1',
  ratedTodaySearch: `${ratedSearch}=0`,
  ratedDaysAgoPrefix: `${ratedSearch}=-`,
  leaveRefreshDelayMs: 500,
  eventCoalesceMs: 1000,
  refreshIntervalMinutes: 15,
  redrawReadKinds: ['loading', 'unavailable'],
} as const;

export const dailyGoals = { reviewTarget: String(policy.reviewTarget), newTarget: String(policy.newTarget) } as const;
export const defaultLayout = 'current';
const commonLayouts = [defaultLayout, 'focus', 'first', 'dailyQuests'];
export const widgetLayouts = { compact: ['studyPulse', ...commonLayouts], tall: commonLayouts };
