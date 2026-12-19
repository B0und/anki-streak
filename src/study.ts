import { Schema } from 'effect';
import { dailyGoals, studyPolicy } from './studyPolicy';

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positive = Schema.Int.check(Schema.isGreaterThan(0));
const studyInput = Schema.Struct({
  days: Schema.Array(count),
  today: count,
  newToday: count,
  introduced: count,
  dueReviews: count,
  includedReview: Schema.Boolean,
  milestone: Schema.String,
  target: Schema.NullOr(positive),
  activeExclusions: Schema.Array(Schema.String),
  clock: Schema.Struct({ at: count, zone: Schema.String, offset: Schema.Int, changes: count }),
});

export function calculateStudy(raw: unknown) {
  const input = Schema.decodeUnknownSync(studyInput)(raw);
  const { averageDays } = studyPolicy;
  const { days, today, newToday, introduced, dueReviews, includedReview, milestone, target } = input;
  const gap = days.indexOf(0);
  const streak = (gap < 0 ? days.length : gap) + Number(today > 0);
  const queueCleared = today > 0 && dueReviews === 0 && includedReview;
  const reviewed = days.slice(0, averageDays).reduce((sum, count) => sum + count, 0);
  function reached() {
    switch (milestone) {
      case 'reviewTarget': return today >= (target ?? Number(dailyGoals.reviewTarget));
      case 'newTarget': return newToday >= (target ?? Number(dailyGoals.newTarget));
      case 'finishDue': return queueCleared;
      case 'streakTarget': return streak > 0 && streak % (target ?? 7) === 0;
      default: return true;
    }
  }
  const { at, offset } = input.clock;
  const localDay = new Date(at + offset - studyPolicy.rolloverHour * 3_600_000);
  const todayRow = (localDay.getUTCDay() + 6) % 7;
  const counts = [...days.slice(0, studyPolicy.historyWeeks * 7 - 1).reverse(), today];
  return {
    kind: 'ready',
    today, newToday, dueReviews, streak,
    clock: input.clock,
    history: { counts, todayRow },
    activeExclusions: input.activeExclusions,
    rewardDay: `${localDay.getUTCFullYear()}-${localDay.getUTCMonth() + 1}-${localDay.getUTCDate()}`,
    queueCleared,
    dailyReviewed: Math.round(reviewed / averageDays),
    dailyLearned: Math.round(introduced / averageDays),
    celebrate: today > 0 && reached(),
  };
}
