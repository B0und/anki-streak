import { Context, Effect, Exit, FiberSet, Layer, Schema, Scope } from 'effect';
import type { Host, StorageModule } from 'nsh';
import type { Activity, Snapshot } from '../native-shell/state';

import { native } from './native';
import { saveWidgetSettings, savePreference, saveGoals, saveExclusions } from './widgetSettings';

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const activitySchema = Schema.Struct({
  kind: Schema.Literal('ready'),
  today: count, streak: count, newToday: count, dueReviews: count, dailyReviewed: count, dailyLearned: count,
  queueCleared: Schema.Boolean,
  clock: Schema.optional(Schema.Struct({ at: count, offset: Schema.Int })),
  history: Schema.Struct({
    counts: Schema.mutable(Schema.Array(count).check(Schema.isBetweenLength(119, 119))),
    todayRow: count.check(Schema.isLessThan(7)),
  }),
});
const home = Schema.fromJsonString(activitySchema);
const key = 'home.activity.v1';

class ShellPlatform extends Context.Service<ShellPlatform, { host: Host; storage: StorageModule }>()('anki/ShellPlatform') {}

const connect = Effect.fn('Shell.connect')(function*() {
  const { host, storage } = yield* ShellPlatform;
  const saved = yield* native('readHome', () => storage.getItem(key)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(home)),
    Effect.catchTags({
      SchemaError: () => Effect.succeed(undefined),
      NativeFailure: (error) => Effect.as(Effect.logWarning('Home cache read failed', { operation: error.operation }), undefined),
    }),
  );
  const data = yield* native('connect', () => host.call<Snapshot>('connect'));
  return { data, saved };
});

const persist = Effect.fn('Shell.persist')(function*(activity: Activity | undefined) {
  const { storage } = yield* ShellPlatform;
  if (!activity) return yield* native('removeHome', () => storage.removeItem(key));
  const value = yield* Schema.decodeUnknownEffect(activitySchema)(activity);
  const json = yield* Schema.encodeEffect(home)(value);
  yield* native('saveHome', () => storage.setItem(key, json));
});

export function makeShellWork(host: Host, storage: StorageModule) {
  const scope = Scope.makeUnsafe();
  const platform = Layer.succeed(ShellPlatform, { host, storage });
  const run = Effect.runSync(FiberSet.makeRuntime<ShellPlatform, unknown, never>().pipe(
    Effect.provide(platform), Scope.provide(scope),
  ));
  return {
    run,
    connect,
    appearance(patch: object, guard: { sessionId: string; deadline: number } | undefined,
      applied: (saved: Effect.Success<ReturnType<typeof saveWidgetSettings>>) => void) {
      return saveWidgetSettings(patch, (settings) => host.call('action', { id: 'widgetSettings', value: settings, ...guard })).pipe(
        Effect.tap((saved) => Effect.sync(() => applied(saved))),
      );
    },
    preference: (id: string, value: string) =>
      savePreference(id, value, (key, valid) => host.call<void>('action', { id: key, value: valid })),
    exclusions: (ids: string[]) =>
      saveExclusions(ids, (value) => host.call<void>('action', { id: 'excluded', value })),
    goals: (goals: Parameters<typeof saveGoals>[0]) =>
      saveGoals(goals, (value) => host.call<void>('action', { id: 'goals', value })),
    submit<A, E>(job: Effect.Effect<A, E, ShellPlatform>, onSuccess: (value: A) => void, onFailure: (error: E) => void = () => {}) {
      run(job.pipe(Effect.match({ onSuccess, onFailure })));
    },
    rememberHome(activity: Activity, previous?: Activity) {
      if (activity.kind === 'loading' || activity.kind === 'unavailable') return previous;
      const saved = activity.kind === 'ready' ? activity : undefined;
      run(persist(saved).pipe(
        Effect.catch((error) => Effect.logWarning('Home cache write failed', { reason: error._tag })),
      ));
      return saved;
    },
    stop() {
      Effect.runFork(Scope.close(scope, Exit.void));
    },
  };
}
