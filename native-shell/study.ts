export type StudyInput = {
  // Yesterday first, extending past the visible heatmap until a missed day.
  days: number[];
  today: number;
  newToday: number;
  introduced: number;
  averageDays: number;
  dueReviews: number;
  includedReview: boolean;
  milestone: string;
  target: number | null;
};

export function calculateStudy(input: StudyInput) {
  const { days, today, newToday, introduced, averageDays, dueReviews, includedReview, milestone, target } = input;
  const gap = days.indexOf(0);
  const streak = (gap < 0 ? days.length : gap) + Number(today > 0);
  const queueCleared = today > 0 && dueReviews === 0 && includedReview;
  const reviewed = days.slice(0, averageDays).reduce((sum, count) => sum + count, 0);
  function reached() {
    switch (milestone) {
      case 'reviewTarget': return today >= (target ?? 20);
      case 'newTarget': return newToday >= (target ?? 5);
      case 'finishDue': return queueCleared;
      case 'streakTarget': return streak > 0 && streak % (target ?? 7) === 0;
      default: return true;
    }
  }
  return {
    streak,
    queueCleared,
    dailyReviewed: Math.round(reviewed / averageDays),
    dailyLearned: Math.round(introduced / averageDays),
    celebrate: today > 0 && reached(),
  };
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isStudyInput(value: unknown): value is StudyInput {
  if (!value || typeof value !== 'object') return false;
  return 'days' in value && Array.isArray(value.days) && value.days.every(count)
    && 'today' in value && count(value.today)
    && 'newToday' in value && count(value.newToday)
    && 'introduced' in value && count(value.introduced)
    && 'averageDays' in value && count(value.averageDays) && value.averageDays > 0
    && 'dueReviews' in value && count(value.dueReviews)
    && 'includedReview' in value && typeof value.includedReview === 'boolean'
    && 'milestone' in value && typeof value.milestone === 'string'
    && 'target' in value && (value.target === null || (count(value.target) && value.target > 0));
}
