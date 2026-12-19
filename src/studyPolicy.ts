export const studyPolicy = {
  rolloverHour: 4,
  historyWeeks: 17,
  averageDays: 30,
  dueSearch: 'is:due -is:suspended -is:buried',
} as const;

export const dailyGoals = { reviewTarget: '20', newTarget: '5' } as const;
export const defaultLayout = 'current';
const commonLayouts = [defaultLayout, 'focus', 'first', 'dailyQuests'];
export const widgetLayouts = { compact: ['studyPulse', ...commonLayouts], tall: commonLayouts };
