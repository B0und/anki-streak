import { Context, Effect, Exit, FiberSet, Layer, Schema, Scope } from 'effect';
import type { ClipboardModule, Host, StorageModule } from 'nsh';
import type { AppSettingsModule } from 'nsh/mobile';
import type { Activity } from '../native-shell/state';

import { NativeFailure, native } from './native';
import {
  hostSnapshotSchema,
  progressSchema,
  saveExclusions,
  saveGoals,
  savePreference,
  saveWidgetSettings,
} from './widgetSettings';

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const activitySchema = Schema.Struct({
  kind: Schema.Literal('ready'),
  today: count, streak: count, newToday: count, dueReviews: count, dailyReviewed: count, dailyLearned: count,
  queueCleared: Schema.Boolean,
  progress: Schema.optionalKey(progressSchema),
  clock: Schema.optional(Schema.Struct({ at: count, offset: Schema.Int })),
  history: Schema.Struct({
    counts: Schema.mutable(Schema.Array(count).check(Schema.isBetweenLength(119, 119))),
    todayRow: count.check(Schema.isLessThan(7)),
  }),
});
const home = Schema.fromJsonString(activitySchema);
const key = 'home.activity.v1';
const clipboardResult = Schema.Literals(['written', 'failed', 'requested']);
const appSettingsResult = Schema.Struct({ opened: Schema.Boolean });

class ShellPlatform extends Context.Service<ShellPlatform, {
  host: Host;
  storage: StorageModule;
  clipboard: ClipboardModule;
  appSettings: AppSettingsModule;
}>()('anki/ShellPlatform') {}

const connect = Effect.fn('Shell.connect')(function*() {
  const { host, storage } = yield* ShellPlatform;
  const saved = yield* native('readHome', () => storage.getItem(key)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(home)),
    Effect.catchTags({
      SchemaError: () => Effect.succeed(undefined),
      NativeFailure: (error) => Effect.as(Effect.logWarning('Home cache read failed', { operation: error.operation }), undefined),
    }),
  );
  const data = yield* native('connect', () => host.call<unknown>('connect')).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(hostSnapshotSchema)),
  );
  return { data, saved };
});

const persist = Effect.fn('Shell.persist')(function*(activity: Activity | undefined) {
  const { storage } = yield* ShellPlatform;
  if (!activity) return yield* native('removeHome', () => storage.removeItem(key));
  const value = yield* Schema.decodeUnknownEffect(activitySchema)(activity);
  const json = yield* Schema.encodeEffect(home)(value);
  yield* native('saveHome', () => storage.setItem(key, json));
});

const writeClipboard = Effect.fn('Shell.clipboard')(function*(text: string) {
  const { clipboard } = yield* ShellPlatform;
  const result = yield* native('clipboard', () => clipboard.writeText(text));
  const write = yield* Schema.decodeUnknownEffect(clipboardResult)(result);
  if (write === 'failed') {
    return yield* new NativeFailure({ operation: 'clipboard', cause: new Error('Clipboard refused the text') });
  }
  return write;
});

const openSettings = Effect.fn('Shell.settings')(function*() {
  const { appSettings } = yield* ShellPlatform;
  const result = yield* native('settings', () => appSettings.open());
  const opened = yield* Schema.decodeUnknownEffect(appSettingsResult)(result);
  if (!opened.opened) {
    return yield* new NativeFailure({ operation: 'settings', cause: new Error('Settings did not open') });
  }
});

export function makeShellWork(
  host: Host,
  storage: StorageModule,
  clipboard: ClipboardModule,
  appSettings: AppSettingsModule,
) {
  const scope = Scope.makeUnsafe();
  const platform = Layer.succeed(ShellPlatform, { host, storage, clipboard, appSettings });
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
    clipboard: (text: string) => writeClipboard(text),
    settings: () => openSettings(),
    preference: (id: string, value: string) =>
      savePreference(id, value, (key, valid, effects) =>
        host.call<void>('action', {
          id: key,
          value: valid,
          redraw: effects.redraw,
          requestNotificationPermission: effects.requestNotificationPermission,
          ...(effects.automatic === undefined ? null : { automatic: effects.automatic }),
        })),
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
