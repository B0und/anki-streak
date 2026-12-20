import { Effect, Schema } from 'effect';
import { widgetLayouts } from './studyPolicy';
import { theme, transparency, widgetPatch as patch } from './agentProtocol';

const saved = Schema.Struct({ theme, transparency });

export const saveWidgetSettings = Effect.fnUntraced(function*(
  input: unknown,
  write: (settings: typeof patch.Type) => Promise<typeof saved.Type>,
) {
  const validated = yield* Schema.decodeUnknownEffect(patch, { onExcessProperty: 'error' })(input);
  const result = yield* Effect.tryPromise(() => write(validated));
  return yield* Schema.decodeUnknownEffect(saved)(result);
});

export function updateWidgetSettings(input: unknown, write: (settings: typeof patch.Type) => Promise<typeof saved.Type>) {
  return Effect.runPromise(saveWidgetSettings(input, write));
}

export const maxGoal = 9999;
const count = Schema.String.check(
  Schema.isPattern(/^[1-9]\d*$/u),
  Schema.makeFilter((value) => Number(value) <= maxGoal),
);
const goals = Schema.Struct({ reviewTarget: count, newTarget: count });
export const validGoal = Schema.is(count);

export function saveGoals(input: typeof goals.Type, write: (value: typeof goals.Type) => Promise<void>) {
  return Effect.runPromise(Effect.gen(function*() {
    const targets = yield* Schema.decodeUnknownEffect(goals)(input);
    yield* Effect.tryPromise(() => write(targets));
    return targets;
  }));
}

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
const rules = new Map(Object.entries(preferences));
const deckIds = Schema.Array(Schema.String.check(Schema.isPattern(/^\d+$/u)));

export function savePreference(id: string, value: string, write: (id: string, value: string) => Promise<void>) {
  return Effect.runPromise(Effect.gen(function*() {
    const schema = rules.get(id);
    if (!schema) return yield* Effect.fail('unsupported-preference' as const);
    const valid = yield* Schema.decodeUnknownEffect(schema)(value);
    yield* Effect.tryPromise(() => write(id, valid));
    return valid;
  }));
}

export function saveExclusions(ids: string[], write: (value: string[]) => Promise<void>) {
  return Effect.runPromise(Effect.gen(function*() {
    const excluded = [...new Set(yield* Schema.decodeUnknownEffect(deckIds)(ids))];
    yield* Effect.tryPromise(() => write(excluded));
    return excluded;
  }));
}
