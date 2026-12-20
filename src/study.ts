import { Effect, Option, Schema } from 'effect';
import { dailyGoals, studyPolicy } from './studyPolicy';

const HOUR_MS = 3_600_000;
const HISTORY_DAYS = studyPolicy.historyWeeks * 7;
const COMPLETED_DAYS = HISTORY_DAYS - 1;

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const clock = Schema.Struct({
  at: count,
  zone: Schema.String,
  offset: Schema.Int,
  changes: count,
});
const dayCounts = Schema.Array(count);
const targetValue = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const proposedHistory = Schema.Union([
  Schema.Struct({ source: Schema.Literal('live'), days: dayCounts }),
  Schema.Struct({ source: Schema.Literal('memo'), clock, days: dayCounts }),
  Schema.Struct({ source: Schema.Literal('saved'), saved: Schema.String }),
]);

const readRequest = Schema.Struct({
  phase: Schema.Literal('read'),
  force: Schema.Boolean,
  clock,
  finished: Schema.Struct({
    clock,
    excluded: Schema.Array(Schema.String),
    milestone: Schema.String,
    target: targetValue,
  }),
  prefs: Schema.Struct({
    milestone: Schema.String,
    target: targetValue,
    animate: Schema.Boolean,
    notifications: Schema.Boolean,
    onboarding: Schema.String,
    firstInstall: count,
    lastUpdate: count,
    lastCelebrationDay: Schema.String,
    lastNotificationDay: Schema.String,
  }),
  decks: Schema.Struct({ excluded: Schema.Array(Schema.String), known: Schema.Array(Schema.String) }),
  observed: Schema.Struct({
    today: count,
    newToday: count,
    introduced: count,
    dueReviews: count,
    includedToday: Schema.optionalKey(count),
  }),
  proposed: proposedHistory,
});

const fallbackRequest = Schema.Struct({
  phase: Schema.Literal('fallback'),
  saved: Schema.String,
  clock,
});

const studyRequest = Schema.Union([readRequest, fallbackRequest]);
type Clock = typeof clock.Type;
type ReadRequest = typeof readRequest.Type;

const readyFields = {
  kind: Schema.Literal('ready'),
  today: count,
  newToday: count,
  dueReviews: count,
  streak: count,
  clock,
  history: Schema.Struct({
    counts: dayCounts,
    todayRow: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  }),
  activeExclusions: Schema.Array(Schema.String),
  rewardDay: Schema.String,
  queueCleared: Schema.Boolean,
  dailyReviewed: count,
  dailyLearned: count,
  celebrate: Schema.Boolean,
};
const snapshot = Schema.Struct({ ...readyFields, olderDays: Schema.optionalKey(dayCounts) });
const savedHistory = Schema.Struct({
  clock,
  history: Schema.Struct({ counts: dayCounts }),
  olderDays: Schema.optionalKey(dayCounts),
});
const savedFallback = Schema.Struct({
  streak: Schema.optionalKey(count),
  streakPending: Schema.optionalKey(Schema.Boolean),
});

const decodeSavedHistory = Schema.decodeUnknownOption(Schema.fromJsonString(savedHistory));
const decodeSavedFallback = Schema.decodeUnknownOption(Schema.fromJsonString(savedFallback));
const encodeSnapshot = Schema.encodeSync(Schema.fromJsonString(snapshot));

const bucket = (value: Clock) => Math.floor((value.at + value.offset) / HOUR_MS);

// A saved or cached clock describes the same study hour only in the same zone and offset.
function sameHour(candidate: Clock, current: Clock) {
  return current.at >= candidate.at
    && current.zone === candidate.zone
    && current.offset === candidate.offset
    && bucket(candidate) === bucket(current);
}

function sameClock(candidate: Clock, current: Clock) {
  return sameHour(candidate, current) && candidate.changes === current.changes;
}

const eligibleHistory = (days: readonly number[]) => days.length >= COMPLETED_DAYS && days.includes(0);

const sameMembers = (left: readonly string[], right: readonly string[]) => {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
};

function acceptedHistory(input: ReadRequest): readonly number[] | null {
  const { force, clock: current, proposed } = input;
  if (force) return proposed.source === 'live' && eligibleHistory(proposed.days) ? proposed.days : null;
  if (proposed.source === 'memo') {
    return sameClock(proposed.clock, current) && eligibleHistory(proposed.days) ? proposed.days : null;
  }
  if (proposed.source === 'saved') {
    const saved = Option.getOrUndefined(decodeSavedHistory(proposed.saved));
    if (saved === undefined || !sameClock(saved.clock, current)) return null;
    if (saved.history.counts.length !== HISTORY_DAYS) return null;
    const days = [...saved.history.counts.slice(0, COMPLETED_DAYS).reverse(), ...(saved.olderDays ?? [])];
    // A full heatmap can hide older days; re-read instead of truncating a run.
    return eligibleHistory(days) ? days : null;
  }
  return eligibleHistory(proposed.days) ? proposed.days : null;
}

function rewardDay(clock: Clock) {
  const localDay = new Date(clock.at + clock.offset - studyPolicy.rolloverHour * HOUR_MS);
  return `${localDay.getUTCFullYear()}-${localDay.getUTCMonth() + 1}-${localDay.getUTCDate()}`;
}

function read(input: ReadRequest) {
  const { clock: observed, prefs, decks, observed: counters, finished } = input;
  // Discard a read whose hour, zone, counter or reward settings moved underneath it.
  if (!sameClock(observed, finished.clock)) return { kind: 'loading' as const, plan: { reread: 'fresh' as const } };
  if (!sameMembers(decks.excluded, finished.excluded)
    || prefs.milestone !== finished.milestone
    || prefs.target !== finished.target) {
    return { kind: 'loading' as const, plan: { reread: 'fresh' as const } };
  }
  const days = acceptedHistory(input);
  if (days === null) return { kind: 'loading' as const, plan: { reread: 'liveHistory' as const } };

  const known = new Set(decks.known);
  const active = [...new Set(decks.excluded.filter((id) => known.has(id)))].sort();
  const milestone = prefs.milestone;
  const target = prefs.target > 0 ? prefs.target : undefined;
  const { averageDays } = studyPolicy;
  const { today, newToday, introduced, dueReviews } = counters;
  const includedReview = active.length === 0
    || (today > 0 && dueReviews === 0 && (counters.includedToday ?? 0) > 0);
  const gap = days.indexOf(0);
  const streak = (gap < 0 ? days.length : gap) + Number(today > 0);
  const queueCleared = today > 0 && dueReviews === 0 && includedReview;
  const reviewed = days.slice(0, averageDays).reduce((sum, value) => sum + value, 0);
  function reached() {
    switch (milestone) {
      case 'reviewTarget': return today >= (target ?? Number(dailyGoals.reviewTarget));
      case 'newTarget': return newToday >= (target ?? Number(dailyGoals.newTarget));
      case 'finishDue': return queueCleared;
      case 'streakTarget': return streak > 0 && streak % (target ?? 7) === 0;
      default: return true;
    }
  }
  const localDay = new Date(observed.at + observed.offset - studyPolicy.rolloverHour * HOUR_MS);
  const todayRow = (localDay.getUTCDay() + 6) % 7;
  const day = rewardDay(observed);
  const celebrate = today > 0 && reached();
  const ready = {
    kind: 'ready' as const,
    today, newToday, dueReviews, streak,
    clock: observed,
    history: { counts: [...days.slice(0, COMPLETED_DAYS).reverse(), today], todayRow },
    activeExclusions: active,
    rewardDay: day,
    queueCleared,
    dailyReviewed: Math.round(reviewed / averageDays),
    dailyLearned: Math.round(introduced / averageDays),
    celebrate,
  };
  const olderDays = days.slice(COMPLETED_DAYS);
  const persisted = olderDays.length === 0 ? ready : { ...ready, olderDays };
  const reward = celebrate
    ? {
        day,
        animate: prefs.animate && prefs.lastCelebrationDay !== day,
        notification: prefs.notifications && prefs.lastNotificationDay !== day,
      }
    : null;
  const onboard = prefs.onboarding === 'complete'
    ? false
    : prefs.onboarding === 'started'
      ? true
      : prefs.lastUpdate <= prefs.firstInstall;
  const expiresAt = (Math.floor((observed.at + observed.offset) / HOUR_MS) + 1) * HOUR_MS - observed.offset;
  return {
    ...ready,
    policy: {
      onboard,
      expiresAt,
      snapshot: encodeSnapshot(persisted),
      historyDays: days,
      reward,
    },
  };
}

function fallback(input: typeof fallbackRequest.Type) {
  const saved = Option.getOrUndefined(decodeSavedFallback(input.saved));
  const streak = saved !== undefined && saved.streakPending === undefined && saved.streak !== undefined
    ? { streak: saved.streak }
    : {};
  return { kind: 'unavailable' as const, rewardDay: rewardDay(input.clock), ...streak };
}

const program = Effect.fnUntraced(function*(raw: unknown) {
  const request = yield* Schema.decodeUnknownEffect(studyRequest, { onExcessProperty: 'error' })(raw);
  return request.phase === 'fallback' ? fallback(request) : read(request);
});

export function calculateStudy(raw: unknown) {
  return Effect.runSync(program(raw));
}
