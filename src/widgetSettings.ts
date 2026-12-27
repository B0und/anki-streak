import policy from '../crates/streak-core/policy.json';
import { Effect, Option, Schema } from 'effect';
import type { Activity, Snapshot } from '../native-shell/state';
import {
  customCharacter,
  theme as themeSchema,
  transparency as transparencySchema,
  widgetPatch as patch,
} from './agentProtocol';
import { native } from './native';
import { dailyGoals, defaultLayout, widgetLayouts } from './studyPolicy';
import { themeOrder } from './themes';

const saved = Schema.Struct({ theme: themeSchema, transparency: transparencySchema });

export const saveWidgetSettings = Effect.fnUntraced(function*(
  input: unknown,
  write: (settings: typeof patch.Type) => Promise<typeof saved.Type>,
) {
  const validated = yield* Schema.decodeUnknownEffect(patch, { onExcessProperty: 'error' })(input);
  const result = yield* native('widgetSettings', () => write(validated));
  return yield* Schema.decodeUnknownEffect(saved)(result);
});

export const maxGoal = policy.maxGoal;
const count = Schema.String.check(
  Schema.isPattern(/^[1-9]\d*$/u),
  Schema.makeFilter((value) => Number(value) <= maxGoal),
);
const goals = Schema.Struct({ reviewTarget: count, newTarget: count });
export const validGoal = Schema.is(count);

export const saveGoals = Effect.fnUntraced(function*(input: typeof goals.Type, write: (value: typeof goals.Type) => Promise<void>) {
  const targets = yield* Schema.decodeUnknownEffect(goals)(input);
  yield* native('goals', () => write(targets));
  return targets;
});

const toggle = Schema.Literals(['on', 'off']);
const preferences = {
  language: Schema.Literals(['system', 'en', 'ru']),
  appearance: Schema.Literals(['system', 'light', 'dark']),
  milestone: Schema.Literals(['firstReview', 'finishDue', 'reviewTarget', 'newTarget', 'streakTarget']),
  notifications: toggle,
  animate: toggle,
  autoDownload: toggle,
  streakTarget: count,
  onboarding: Schema.Literals(['started', 'complete']),
  'earned-achievements': Schema.String.check(Schema.isPattern(/^(firstReview|clearQueue|weekStreak|monthStreak)(,(firstReview|clearQueue|weekStreak|monthStreak))*$/u)),
  'layout-compact': Schema.Literals(widgetLayouts.compact),
  'layout-tall': Schema.Literals(widgetLayouts.tall),
};
export const preferenceKeys = Object.keys(preferences).filter((key) => key !== 'autoDownload');
class UnsupportedPreference extends Schema.TaggedError<UnsupportedPreference>()('UnsupportedPreference', {
  id: Schema.String,
}) {}
const rules = new Map(Object.entries(preferences));
const deckIds = Schema.Array(Schema.String.check(Schema.isPattern(/^\d+$/u)));

const redrawPreferences = new Set(['language', 'streakTarget', 'layout-compact', 'layout-tall']);
export type PreferenceEffects = {
  readonly redraw: boolean;
  readonly requestNotificationPermission: boolean;
  readonly automatic?: boolean;
};
export function preferenceEffect(id: string, value: string): PreferenceEffects {
  return {
    redraw: redrawPreferences.has(id),
    requestNotificationPermission: id === 'notifications' && value === 'on',
    ...(id === 'autoDownload' ? { automatic: value === 'on' } : null),
  };
}

export const savePreference = Effect.fnUntraced(function*(
  id: string,
  value: string,
  write: (id: string, value: string, effects: PreferenceEffects) => Promise<void>,
) {
  const schema = rules.get(id);
  if (!schema) return yield* new UnsupportedPreference({ id });
  const valid = yield* Schema.decodeUnknownEffect(schema)(value);
  const effects = preferenceEffect(id, valid);
  yield* native('preference', () => write(id, valid, effects));
  return valid;
});

export const saveExclusions = Effect.fnUntraced(function*(ids: string[], write: (value: string[]) => Promise<void>) {
  const excluded = [...new Set(yield* Schema.decodeUnknownEffect(deckIds)(ids))];
  yield* native('excluded', () => write(excluded));
  return excluded;
});

const nonNegative = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const boundsSchema = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  size: Schema.Literals(['compact', 'tall']),
  id: Schema.Int,
});
export const progressSchema = Schema.Struct({
  awards: Schema.Array(Schema.String),
  completed: nonNegative,
  remaining: nonNegative,
  interval: nonNegative,
});
const activitySchema = Schema.Struct({
  kind: Schema.Literals(['ready', 'loading', 'unavailable', 'missing', 'permission', 'unsupported']),
  streak: Schema.optionalKey(nonNegative),
  today: Schema.optionalKey(nonNegative),
  newToday: Schema.optionalKey(nonNegative),
  dueReviews: Schema.optionalKey(nonNegative),
  queueCleared: Schema.optionalKey(Schema.Boolean),
  progress: Schema.optionalKey(progressSchema),
  activeExclusions: Schema.optionalKey(Schema.Array(Schema.String)),
  configuredExclusions: Schema.optionalKey(Schema.Array(Schema.String)),
  dailyReviewed: Schema.optionalKey(nonNegative),
  dailyLearned: Schema.optionalKey(nonNegative),
  clock: Schema.optionalKey(Schema.Struct({ at: nonNegative, offset: Schema.Int })),
  history: Schema.optionalKey(Schema.Struct({
    counts: Schema.Array(nonNegative),
    todayRow: nonNegative.check(Schema.isLessThan(7)),
  })),
  rewardDay: Schema.optionalKey(Schema.String),
  expiresAt: Schema.optionalKey(nonNegative),
  celebrate: Schema.optionalKey(Schema.Boolean),
});

export const hostSnapshotSchema = Schema.Struct({
  customCharacters: Schema.Array(Schema.Unknown),
  updateRestart: Schema.optionalKey(Schema.Boolean),
  sizes: Schema.Array(boundsSchema),
  notificationsAllowed: Schema.Boolean,
  accessibilityEnabled: Schema.Boolean,
  accessibilityConnected: Schema.Boolean,
  signedIn: Schema.Boolean,
  firstInstall: Schema.Number,
  lastUpdate: Schema.Number,
  dark: Schema.Boolean,
  automatic: Schema.Boolean,
  lastCheck: Schema.Number,
  pendingCelebration: Schema.optionalKey(Schema.String),
  theme: Schema.optionalKey(Schema.Unknown),
  transparency: Schema.optionalKey(Schema.Unknown),
  excluded: Schema.Array(Schema.String),
  prefs: Schema.Record(Schema.String, Schema.String),
  activity: activitySchema,
});
export type HostSnapshot = typeof hostSnapshotSchema.Type;
export type SnapshotEnvironment = {
  readonly ru: boolean;
  readonly apiLevel?: number;
  readonly formatTime: (millis: number) => string;
};

function normalizeActivity(raw: typeof activitySchema.Type): Activity {
  return {
    kind: raw.kind,
    ...(raw.streak === undefined ? null : { streak: raw.streak }),
    ...(raw.today === undefined ? null : { today: raw.today }),
    ...(raw.newToday === undefined ? null : { newToday: raw.newToday }),
    ...(raw.dueReviews === undefined ? null : { dueReviews: raw.dueReviews }),
    ...(raw.progress === undefined ? null : { progress: raw.progress }),
    ...(raw.queueCleared === undefined ? null : { queueCleared: raw.queueCleared }),
    ...(raw.activeExclusions === undefined ? null : { activeExclusions: [...raw.activeExclusions] }),
    ...(raw.dailyReviewed === undefined ? null : { dailyReviewed: raw.dailyReviewed }),
    ...(raw.dailyLearned === undefined ? null : { dailyLearned: raw.dailyLearned }),
    ...(raw.clock === undefined ? null : { clock: { at: raw.clock.at, offset: raw.clock.offset } }),
    ...(raw.history === undefined
      ? null
      : { history: { counts: [...raw.history.counts], todayRow: raw.history.todayRow } }),
    ...(raw.rewardDay === undefined ? null : { rewardDay: raw.rewardDay }),
  };
}

const studyReadSchema = Schema.Struct({ activity: activitySchema, success: Schema.Boolean });
export type StudyRead = { readonly activity: Activity; readonly success: boolean };
export function parseStudyRead(raw: unknown): StudyRead | null {
  const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(studyReadSchema)(raw));
  if (decoded === undefined) return null;
  return { activity: normalizeActivity(decoded.activity), success: decoded.success };
}

const deckSchema = Schema.Struct({ id: Schema.String, name: Schema.String });
const decksSchema = Schema.NullOr(Schema.Array(deckSchema));
export type Deck = typeof deckSchema.Type;
export function parseDecks(raw: unknown): Deck[] | null {
  const decks = Option.getOrUndefined(Schema.decodeUnknownOption(decksSchema)(raw));
  if (decks === undefined || decks === null) return null;
  return [...decks].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

export function decodeHostSnapshot(raw: unknown): HostSnapshot | null {
  return Option.getOrUndefined(Schema.decodeUnknownOption(hostSnapshotSchema)(raw)) ?? null;
}

const builtInThemes: ReadonlySet<string> = new Set(themeOrder);
const decodePreference = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value));

export function normalizeHostSnapshot(raw: HostSnapshot, environment: SnapshotEnvironment): Snapshot {
  const prefs: Record<string, string> = {};
  for (const id of ['language', 'appearance', 'milestone', 'notifications', 'animate', 'onboarding', 'earned-achievements'] as const) {
    const value = raw.prefs[id];
    if (value === undefined) continue;
    const valid = decodePreference(preferences[id], value);
    if (typeof valid === 'string') prefs[id] = valid;
  }
  for (const id of ['pinned', 'positionLocked', 'sharing']) {
    const value = raw.prefs[id];
    if (value === 'on' || value === 'off') prefs[id] = value;
  }
  const goal = (value: string | undefined, fallback: string) => {
    if (value === undefined) return fallback;
    const valid = decodePreference(count, value);
    return typeof valid === 'string' ? valid : fallback;
  };
  prefs.streakTarget = goal(raw.prefs.streakTarget, String(policy.streakTarget));
  prefs.reviewTarget = goal(raw.prefs.reviewTarget, dailyGoals.reviewTarget);
  prefs.newTarget = goal(raw.prefs.newTarget, dailyGoals.newTarget);
  for (const size of ['compact', 'tall'] as const) {
    const schema = preferences[`layout-${size}`];
    const selected = decodePreference(schema, raw.prefs[`layout-${size}`])
      ?? decodePreference(schema, raw.prefs.layout)
      ?? defaultLayout;
    prefs[`layout-${size}`] = String(selected);
  }
  const customCharacters = raw.customCharacters.flatMap((entry) => {
    const decoded = decodePreference(customCharacter, entry);
    return decoded === undefined ? [] : [decoded];
  });
  const rawTheme = decodePreference(Schema.String, raw.theme);
  const validTheme = typeof rawTheme === 'string' && decodePreference(themeSchema, rawTheme) !== undefined;
  prefs.theme = validTheme && (builtInThemes.has(rawTheme) || customCharacters.some((entry) => entry.id === rawTheme))
    ? rawTheme
    : 'miku';
  const rawTransparency = decodePreference(Schema.Number, raw.transparency);
  const transparency = typeof rawTransparency === 'number' && Number.isFinite(rawTransparency)
    ? Math.min(100, Math.max(0, Math.trunc(rawTransparency)))
    : 0;
  prefs.transparency = String(transparency);
  prefs.autoDownload = raw.automatic ? 'on' : 'off';
  const activity = normalizeActivity(raw.activity);
  return {
    customCharacters: [...customCharacters],
    ...(raw.updateRestart === undefined ? null : { updateRestart: raw.updateRestart }),
    sizes: raw.sizes.map(({ width, height, size, id }) => ({ width, height, size, id })),
    prefs,
    excluded: [...raw.excluded],
    activity,
    dark: raw.dark,
    ru: environment.ru,
    signedIn: raw.signedIn,
    firstInstall: raw.firstInstall,
    lastUpdate: raw.lastUpdate,
    notificationsAllowed: raw.notificationsAllowed,
    accessibilityEnabled: raw.accessibilityEnabled,
    accessibilityConnected: raw.accessibilityConnected,
    apiLevel: environment.apiLevel,
    ...(raw.lastCheck > 0 ? { lastCheck: environment.formatTime(raw.lastCheck) } : null),
    ...(raw.pendingCelebration === undefined ? null : { pendingCelebration: raw.pendingCelebration }),
  };
}
