import { Effect, Option, Schema } from 'effect';
import { dailyGoals, studyPolicy } from './studyPolicy';
import { validGoal } from './widgetSettings';

const HOUR_MS = 3_600_000;
const HISTORY_DAYS = studyPolicy.historyWeeks * 7;
const COMPLETED_DAYS = HISTORY_DAYS - 1;

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const offset = Schema.Int.check(Schema.isBetween({ minimum: -2_147_483_648, maximum: 2_147_483_647 }));
const nonEmpty = Schema.NonEmptyString;
const clock = Schema.Struct({
  at: count,
  zone: nonEmpty,
  offset,
  changes: count,
});
const dayCounts = Schema.Array(count);
const historyCounts = dayCounts.check(Schema.isBetweenLength(HISTORY_DAYS, HISTORY_DAYS));
const historyDays = dayCounts.check(
  Schema.isMinLength(COMPLETED_DAYS),
  Schema.makeFilter((days) => days.includes(0), { expected: 'a completed history including zero' }),
);
const exclusions = Schema.Array(nonEmpty);
const history = Schema.Struct({
  counts: historyCounts,
  todayRow: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
});
const targetValue = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const proposedHistory = Schema.Union([
  Schema.Struct({ source: Schema.Literal('live'), days: dayCounts }),
  Schema.Struct({ source: Schema.Literal('memo'), clock, days: dayCounts }),
  Schema.Struct({ source: Schema.Literal('saved'), saved: Schema.String }),
]);

// Published packages still receive this two-phase read request. Keep its shape stable.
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

// The native adapter sends the stored study settings and every available history candidate.
const refreshSnapshot = Schema.Struct({
  clock,
  prefs: Schema.Record(Schema.String, Schema.String),
  excluded: Schema.Array(Schema.String),
});
const refreshRequest = Schema.Struct({
  phase: Schema.Literal('refresh'),
  force: Schema.Boolean,
  started: refreshSnapshot,
  finished: refreshSnapshot,
  knownDecks: Schema.Array(Schema.String),
  observed: Schema.Struct({
    today: count,
    newToday: count,
    introduced: count,
    dueReviews: count,
    includedToday: Schema.optionalKey(count),
  }),
  history: Schema.Struct({
    saved: Schema.optionalKey(Schema.String),
    live: Schema.optionalKey(dayCounts),
  }),
});

const fallbackRequest = Schema.Struct({
  phase: Schema.Literal('fallback'),
  saved: Schema.String,
  clock,
  eventOnly: Schema.optionalKey(Schema.Boolean),
  excluded: Schema.optionalKey(Schema.Array(Schema.String)),
  last: Schema.optionalKey(Schema.Unknown),
});

const studyRequest = Schema.Union([readRequest, refreshRequest, fallbackRequest]);
type Clock = typeof clock.Type;
type ReadRequest = typeof readRequest.Type;
type RefreshRequest = typeof refreshRequest.Type;
type FallbackRequest = typeof fallbackRequest.Type;
type ReadPrefs = Omit<ReadRequest['prefs'], 'target'> & { target: number };
type ReadFinished = Omit<ReadRequest['finished'], 'target'> & { target: number };
type EvaluatedRead = {
  clock: Clock;
  finished: ReadFinished;
  prefs: ReadPrefs;
  decks: ReadRequest['decks'];
  observed: ReadRequest['observed'];
};

const readyFields = {
  kind: Schema.Literal('ready'),
  today: count,
  newToday: count,
  dueReviews: count,
  streak: count,
  clock,
  history,
  activeExclusions: exclusions,
  configuredExclusions: exclusions,
  rewardDay: nonEmpty,
  expiresAt: count,
  queueCleared: Schema.Boolean,
  dailyReviewed: count,
  dailyLearned: count,
  celebrate: Schema.Boolean,
};
type ReadyCheck = {
  today: number;
  clock: Clock;
  history: { counts: readonly number[] };
  expiresAt: number;
};
function checkReady(value: ReadyCheck) {
  const issues: Array<{ path: Array<string>; issue: string }> = [];
  if (value.expiresAt <= value.clock.at) {
    issues.push({ path: ['expiresAt'], issue: 'expiresAt must follow clock.at' });
  }
  if (value.history.counts[HISTORY_DAYS - 1] !== value.today) {
    issues.push({ path: ['history', 'counts'], issue: 'history must end with today' });
  }
  return issues;
}
const readyIssues = Schema.makeFilter(checkReady, { expected: 'a consistent ready study snapshot' });
const readyCore = Schema.Struct(readyFields).check(readyIssues);
const rewardDecision = Schema.Struct({
  day: nonEmpty,
  animate: Schema.Boolean,
  notification: Schema.Boolean,
});
const rewardPolicy = Schema.Struct({
  snapshot: Schema.String,
  reward: Schema.NullOr(rewardDecision),
});
const readPolicy = Schema.Struct({
  snapshot: Schema.String,
  historyDays,
  reward: Schema.NullOr(rewardDecision),
});
const readyResultIssues = Schema.makeFilter((value: ReadyCheck & {
  celebrate: boolean;
  rewardDay: string;
  policy: {
    historyDays?: readonly number[];
    reward: typeof rewardDecision.Type | null;
  };
}) => {
  const issues = checkReady(value);
  const days = value.policy.historyDays;
  if (days !== undefined) {
    const completed = days.slice(0, COMPLETED_DAYS);
    if (!completed.every((day, index) => day === value.history.counts[COMPLETED_DAYS - 1 - index])) {
      issues.push({ path: ['policy', 'historyDays'], issue: 'policy history must match ready history' });
    }
  }
  const reward = value.policy.reward;
  if ((reward !== null) !== value.celebrate) {
    issues.push({ path: ['policy', 'reward'], issue: 'reward must follow celebration' });
  } else if (reward !== null && reward.day !== value.rewardDay) {
    issues.push({ path: ['policy', 'reward', 'day'], issue: 'reward day must match rewardDay' });
  }
  return issues;
}, { expected: 'a consistent ready study result' });
const readResult = Schema.Struct({ ...readyFields, policy: readPolicy }).check(readyResultIssues);
const refreshResult = Schema.Struct({ ...readyFields, policy: rewardPolicy }).check(readyResultIssues);
const snapshot = Schema.Struct({ ...readyFields, olderDays: Schema.optionalKey(dayCounts) }).check(readyIssues);
const loadingResult = Schema.Struct({
  kind: Schema.Literal('loading'),
  plan: Schema.Struct({
    reread: Schema.Union([Schema.Literal('fresh'), Schema.Literal('liveHistory')]),
  }),
});
const unavailableResult = Schema.Struct({
  kind: Schema.Literal('unavailable'),
  rewardDay: nonEmpty,
  streak: Schema.optionalKey(count),
});
const savedHistory = Schema.Struct({
  clock,
  history: Schema.Struct({ counts: historyCounts }),
  olderDays: Schema.optionalKey(dayCounts),
});
const savedFallback = Schema.Struct({
  streak: Schema.optionalKey(count),
  streakPending: Schema.optionalKey(Schema.Boolean),
});

const decodeSavedHistory = Schema.decodeUnknownOption(Schema.fromJsonString(savedHistory));
const decodeSavedSnapshot = Schema.decodeUnknownOption(Schema.fromJsonString(snapshot));
const decodeSavedFallback = Schema.decodeUnknownOption(Schema.fromJsonString(savedFallback));
const decodeSnapshot = Schema.decodeUnknownOption(snapshot);
const decodeSnapshotStrict = Schema.decodeUnknownSync(snapshot, { onExcessProperty: 'error' });
const decodeReadyCore = Schema.decodeUnknownSync(readyCore, { onExcessProperty: 'error' });
const encodeSnapshot = Schema.encodeSync(Schema.fromJsonString(snapshot));
const decodeHistoryDays = Schema.decodeUnknownSync(historyDays);
const decodeReadResult = Schema.decodeUnknownSync(readResult, { onExcessProperty: 'error' });
const decodeRefreshResult = Schema.decodeUnknownSync(refreshResult, { onExcessProperty: 'error' });
const decodeLoadingResult = Schema.decodeUnknownSync(loadingResult, { onExcessProperty: 'error' });
const decodeUnavailableResult = Schema.decodeUnknownSync(unavailableResult, { onExcessProperty: 'error' });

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

const sortedUnique = (values: readonly string[]) => [...new Set(values)].sort();

function activeExclusions(decks: { excluded: readonly string[]; known: readonly string[] }) {
  const known = new Set(decks.known);
  return sortedUnique(decks.excluded.filter((id) => known.has(id)));
}

function savedDays(saved: typeof savedHistory.Type) {
  const days = [...saved.history.counts.slice(0, COMPLETED_DAYS).reverse(), ...(saved.olderDays ?? [])];
  // A full heatmap can hide older days; re-read instead of truncating a run.
  return eligibleHistory(days) ? days : null;
}

function savedHistoryDays(value: string, current: Clock) {
  const saved = Option.getOrUndefined(decodeSavedHistory(value));
  if (saved === undefined || !sameClock(saved.clock, current)) return null;
  return savedDays(saved);
}

const defaultTargets = {
  reviewTarget: Number(dailyGoals.reviewTarget),
  newTarget: Number(dailyGoals.newTarget),
  streakTarget: 7,
} as const;

// Validate the same settings the native adapter read before and after provider I/O.
function parseTarget(milestone: string, value: string) {
  if (validGoal(value)) return Number(value);
  if (milestone === 'reviewTarget') return defaultTargets.reviewTarget;
  if (milestone === 'newTarget') return defaultTargets.newTarget;
  if (milestone === 'streakTarget') return defaultTargets.streakTarget;
  return 0;
}

function settingsOf(prefs: Readonly<Record<string, string>>) {
  const milestone = prefs.milestone || 'firstReview';
  return {
    milestone,
    target: parseTarget(milestone, prefs[milestone] ?? ''),
    animate: prefs.animate !== 'off',
    notifications: prefs.notifications === 'on',
    lastCelebrationDay: prefs.lastCelebrationDay ?? '',
    lastNotificationDay: prefs.lastNotificationDay ?? '',
  };
}

function acceptedHistory(input: ReadRequest): readonly number[] | null {
  const { force, clock: current, proposed } = input;
  if (force) return proposed.source === 'live' && eligibleHistory(proposed.days) ? proposed.days : null;
  if (proposed.source === 'memo') {
    return sameClock(proposed.clock, current) && eligibleHistory(proposed.days) ? proposed.days : null;
  }
  if (proposed.source === 'saved') return savedHistoryDays(proposed.saved, current);
  return eligibleHistory(proposed.days) ? proposed.days : null;
}

function chosenHistory(input: RefreshRequest, current: Clock): readonly number[] | null {
  const { force, history } = input;
  if (history.live !== undefined) return eligibleHistory(history.live) ? history.live : null;
  if (force || history.saved === undefined) return null;
  return savedHistoryDays(history.saved, current);
}

function staleRead(input: EvaluatedRead) {
  // Discard a read whose hour, zone, counter or reward settings moved underneath it.
  if (!sameClock(input.clock, input.finished.clock)) return true;
  return !sameMembers(input.decks.excluded, input.finished.excluded)
    || input.prefs.milestone !== input.finished.milestone
    || input.prefs.target !== input.finished.target;
}

function loadingPlan(reread: 'fresh' | 'liveHistory') {
  return decodeLoadingResult({ kind: 'loading', plan: { reread } });
}

function rewardDay(clock: Clock) {
  const localDay = new Date(clock.at + clock.offset - studyPolicy.rolloverHour * HOUR_MS);
  return `${localDay.getUTCFullYear()}-${localDay.getUTCMonth() + 1}-${localDay.getUTCDate()}`;
}

function readyResultFor(input: EvaluatedRead, days: readonly number[], legacy = false) {
  const { clock: observed, prefs, decks, observed: counters } = input;
  const active = activeExclusions(decks);
  const configured = sortedUnique(decks.excluded);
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
      case 'reviewTarget': return today >= (target ?? defaultTargets.reviewTarget);
      case 'newTarget': return newToday >= (target ?? defaultTargets.newTarget);
      case 'finishDue': return queueCleared;
      case 'streakTarget': return streak > 0 && streak % (target ?? defaultTargets.streakTarget) === 0;
      default: return true;
    }
  }
  const localDay = new Date(observed.at + observed.offset - studyPolicy.rolloverHour * HOUR_MS);
  const todayRow = (localDay.getUTCDay() + 6) % 7;
  const day = rewardDay(observed);
  const celebrate = today > 0 && reached();
  const ready: typeof readyCore.Type = {
    kind: 'ready',
    today, newToday, dueReviews, streak,
    clock: observed,
    history: { counts: [...days.slice(0, COMPLETED_DAYS).reverse(), today], todayRow },
    activeExclusions: active,
    configuredExclusions: configured,
    rewardDay: day,
    expiresAt: (bucket(observed) + 1) * HOUR_MS - observed.offset,
    queueCleared,
    dailyReviewed: Math.round(reviewed / averageDays),
    dailyLearned: Math.round(introduced / averageDays),
    celebrate,
  };
  const reward = celebrate
    ? {
        day,
        animate: prefs.animate && prefs.lastCelebrationDay !== day,
        notification: prefs.notifications && prefs.lastNotificationDay !== day,
      }
    : null;
  const validReady = decodeReadyCore(ready);
  const historyDays = decodeHistoryDays(days);
  const olderDays = historyDays.slice(COMPLETED_DAYS);
  const persisted = olderDays.length === 0 ? validReady : { ...validReady, olderDays };
  const policy = {
    snapshot: encodeSnapshot(decodeSnapshotStrict(persisted)),
    reward,
  };
  return legacy
    ? decodeReadResult({ ...validReady, policy: { ...policy, historyDays } })
    : decodeRefreshResult({ ...validReady, policy });
}

function read(input: ReadRequest) {
  if (staleRead(input)) return loadingPlan('fresh');
  const days = acceptedHistory(input);
  if (days === null) return loadingPlan('liveHistory');
  return readyResultFor(input, days, true);
}

function refreshView(input: RefreshRequest): EvaluatedRead {
  const started = settingsOf(input.started.prefs);
  const finished = settingsOf(input.finished.prefs);
  return {
    clock: input.started.clock,
    finished: {
      clock: input.finished.clock,
      excluded: input.finished.excluded,
      milestone: finished.milestone,
      target: finished.target,
    },
    prefs: {
      milestone: started.milestone,
      target: started.target,
      animate: finished.animate,
      notifications: finished.notifications,
      lastCelebrationDay: finished.lastCelebrationDay,
      lastNotificationDay: finished.lastNotificationDay,
    },
    decks: { excluded: input.started.excluded, known: input.knownDecks },
    observed: input.observed,
  };
}

function refresh(input: RefreshRequest) {
  const normalized = refreshView(input);
  if (staleRead(normalized)) return loadingPlan('fresh');
  const days = chosenHistory(input, normalized.clock);
  if (days === null) return loadingPlan('liveHistory');
  return readyResultFor(normalized, days);
}

function currentSnapshot(value: unknown, current: Clock, excluded?: readonly string[]) {
  const snapshot = Option.getOrUndefined(decodeSnapshot(value));
  if (snapshot === undefined) return null;
  if (!sameClock(snapshot.clock, current) || current.at >= snapshot.expiresAt) return null;
  if (snapshot.rewardDay !== rewardDay(current)) return null;
  // Older saved snapshots lack the configured set; they cannot safely reuse exclusions.
  if (excluded !== undefined && !sameMembers(snapshot.configuredExclusions, excluded)) return null;
  return snapshot;
}

function reusedReady(input: FallbackRequest) {
  // A still-current launcher snapshot may survive a transient automatic provider failure.
  if (input.last !== undefined && input.last !== null) {
    const last = currentSnapshot(input.last, input.clock, input.excluded);
    if (last !== null) return last;
  }
  const saved = Option.getOrUndefined(decodeSavedSnapshot(input.saved));
  if (saved === undefined) return null;
  return currentSnapshot(saved, input.clock, input.excluded);
}

function savedStreak(saved: string) {
  const decoded = Option.getOrUndefined(decodeSavedFallback(saved));
  return decoded !== undefined && decoded.streakPending === undefined && decoded.streak !== undefined
    ? { streak: decoded.streak }
    : {};
}

function fallback(input: FallbackRequest) {
  if (input.eventOnly === true) {
    const ready = reusedReady(input);
    if (ready !== null) return ready;
  }
  return decodeUnavailableResult({
    kind: 'unavailable',
    rewardDay: rewardDay(input.clock),
    ...savedStreak(input.saved),
  });
}

const program = Effect.fnUntraced(function*(raw: unknown) {
  const request = yield* Schema.decodeUnknownEffect(studyRequest, { onExcessProperty: 'error' })(raw);
  if (request.phase === 'fallback') return fallback(request);
  if (request.phase === 'refresh') return refresh(request);
  return read(request);
});

export function calculateStudy(raw: unknown) {
  return Effect.runSync(program(raw));
}
