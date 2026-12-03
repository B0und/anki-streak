import { Effect, Option, Schema } from 'effect';
import { requireNativeModule } from 'expo';

import { reportEffectFailure } from './effectReporting';
import { settings } from './preferences';
import { studyClock, travelCutover, updateStudyStreak } from './studyStreak';
import { themeOrder, type WidgetTheme } from './themes';

export type ReviewMood = 'waiting' | 'happy';

const anki = requireNativeModule<{
  readonly historyRows: number;
  readonly historyColumns: number;
  getWidgetTheme(): unknown;
  setWidgetTheme(theme: WidgetTheme): void;
  getWidgetBackgroundTransparency(): number;
  setWidgetBackgroundTransparency(value: number): void;
  readActivity(): Promise<unknown>;
  readDecks(): Promise<unknown>;
  getDueReviewExcludedDecks(): string[];
  setDueReviewExcludedDecks(ids: readonly string[]): void;
  requestPermission(): Promise<unknown>;
  pinWidget(): Promise<'requested' | 'use-picker'>;
  openAnki(): Promise<'opened' | 'missing'>;
}>('AnkiActivity');

export const {
  pinWidget, openAnki, getWidgetBackgroundTransparency, setWidgetBackgroundTransparency, setWidgetTheme,
  getDueReviewExcludedDecks, setDueReviewExcludedDecks,
} = anki;
export const historyRows: number = anki.historyRows;
export const historyColumns: number = anki.historyColumns;
export const historyDays = historyRows * historyColumns;

const Decks = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String }));
export type AnkiDeck = (typeof Decks.Type)[number];
export const readDecks = Effect.tryPromise(() => anki.readDecks()).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(Decks)),
  Effect.map((decks) => [...decks].sort((left, right) => left.name.localeCompare(right.name))),
);

export const requestAnkiPermission = Effect.tryPromise(() => anki.requestPermission()).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(Schema.Struct({ granted: Schema.Boolean, canAskAgain: Schema.Boolean }))),
);

export function getWidgetTheme(): WidgetTheme {
  const id = anki.getWidgetTheme();
  return themeOrder.find((theme) => theme === id) ?? 'miku';
}

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
const reviewHistory = Schema.Struct({
  counts: Schema.Array(count).check(Schema.isMinLength(historyDays), Schema.isMaxLength(historyDays)),
  todayRow: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThan(historyRows)),
});
export type ReviewHistory = typeof reviewHistory.Type;

const activityFields = {
  kind: Schema.Literal('ready'),
  today: count,
  newToday: count,
  dueReviews: count,
  streak: count,
  history: reviewHistory,
  dailyReviewed: count,
  dailyLearned: count,
};
const readyActivity = Schema.Struct({
  ...activityFields,
  clock: Schema.optional(studyClock),
  streakPending: Schema.optional(Schema.Boolean),
  travel: Schema.optional(travelCutover),
});
const providerActivity = Schema.Union([
  Schema.Struct({ ...activityFields, clock: studyClock }),
  Schema.Struct({ kind: Schema.Literals(['permission', 'missing', 'unsupported']) }),
]);
type ProviderActivity = typeof providerActivity.Type;
export type AnkiActivity = (typeof readyActivity.Type & { mood: ReviewMood })
  | Exclude<ProviderActivity, { kind: 'ready' }>
  | { kind: 'unavailable' };

const activityPreference = 'last-review-activity';
const decodeSnapshot = Schema.decodeUnknownOption(Schema.fromJsonString(readyActivity));

function withMood(data: typeof readyActivity.Type): Extract<AnkiActivity, { kind: 'ready' }> {
  return { ...data, mood: data.today > 0 ? 'happy' : 'waiting' };
}

export function readCachedActivity() {
  const snapshot = readSavedActivity();
  return Option.isSome(snapshot) ? withMood(snapshot.value) : null;
}

function readSavedActivity() {
  return decodeSnapshot(settings.getPreference(activityPreference));
}

export const readActivityEffect = Effect.tryPromise(() => anki.readActivity()).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(providerActivity)),
  Effect.flatMap((data): Effect.Effect<AnkiActivity> => {
    if (data.kind !== 'ready') return Effect.succeed(data);
    return Effect.try(() => {
      const previous = Option.getOrUndefined(readSavedActivity());
      const activity = { ...data, ...updateStudyStreak(previous, data) };
      settings.setPreference(activityPreference, JSON.stringify(activity));
      return withMood(activity);
    }).pipe(reportEffectFailure('ankidroid.save-activity'), Effect.catch((error) => Effect.logWarning('Could not save review activity', error).pipe(
      Effect.as<AnkiActivity>({ kind: 'unavailable' }),
    )));
  }),
  reportEffectFailure('ankidroid.read-activity'),
  Effect.catch((error) => Effect.logWarning('AnkiDroid activity unavailable', error).pipe(
    Effect.as<AnkiActivity>({ kind: 'unavailable' }),
  )),
);
