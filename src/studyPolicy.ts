const ratedSearch = 'prop:rated';
const averageDays = 30;

export const studyPolicy = {
  preferenceKeys: [
    'milestone', 'reviewTarget', 'newTarget', 'streakTarget',
    'animate', 'notifications', 'lastCelebrationDay', 'lastNotificationDay',
  ],
  rolloverHour: 4,
  historyWeeks: 17,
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

export const dailyGoals = { reviewTarget: '20', newTarget: '5' } as const;
export const defaultLayout = 'current';
const commonLayouts = [defaultLayout, 'focus', 'first', 'dailyQuests'];
export const widgetLayouts = { compact: ['studyPulse', ...commonLayouts], tall: commonLayouts };
