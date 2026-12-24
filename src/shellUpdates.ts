import { Clock, Effect, Result, Schema } from 'effect';
import type { Host } from 'nsh';
import type { State } from '../native-shell/state';
import { native } from './native';
import { runUpdater, updateSchema } from './updater';

interface UpdatePlatform {
  host: Host;
  state: () => State;
  change: (patch: Partial<State>) => void;
  installedChannel: State['channel'];
  bundledBuild: number;
  build: () => number;
  checkForPackage: () => Promise<{ build: number } | null>;
  downloadPackage: () => Promise<void>;
  launch: (work: Effect.Effect<void>) => void;
}

export function makeUpdates({
  host, state, change, installedChannel, bundledBuild, build, checkForPackage, downloadPackage, launch,
}: UpdatePlatform) {
  let lastCheck = 0;
  let sequence = 0;

  const canPrefetch = native('canPrefetch', () => host.call<boolean>('canPrefetch', null)).pipe(
    Effect.catchTag('NativeFailure', () => Effect.succeed(false)),
  );
  const autoDownload = () => state().prefs.autoDownload !== 'off';

  const stageInterface = Effect.fnUntraced(function*(ticket: number, manual: boolean) {
    const permitted = () => manual || !autoDownload() ? Effect.succeed(manual) : canPrefetch;
    if (!(yield* permitted()) || ticket !== sequence) return;
    const pkg = yield* native('checkForPackage', checkForPackage);
    if (!pkg || ticket !== sequence) return;
    const plan = runUpdater({
      op: 'stagePlan',
      manual,
      autoDownloadEnabled: autoDownload(),
      prefetchAllowed: yield* permitted(),
      packageBuild: pkg.build,
      bundledBuild,
      runningBuild: build(),
      stagedBuild: state().stagedBuild ?? null,
    });
    if (!plan.stage || ticket !== sequence) return;
    change({ downloadingBuild: pkg.build });
    yield* native('downloadPackage', downloadPackage).pipe(
      Effect.match({
        onSuccess: () => change({ stagedBuild: pkg.build, restartPrompt: true, otaFailure: undefined }),
        onFailure: () => {
          if (manual && ticket === sequence) change({ otaFailure: 'download' });
        },
      }),
      Effect.ensuring(Effect.sync(() => change({ downloadingBuild: undefined }))),
    );
  });

  const check = Effect.fnUntraced(function*(manual: boolean): Effect.fn.Return<void> {
    const { channel, updating, checking, ready, update: previous, apkStatus } = state();
    const gate = runUpdater({
      op: 'checkGate',
      manual,
      channel,
      installedChannel,
      now: yield* Clock.currentTimeMillis,
      lastCheck,
      updating: !!updating,
      checking: !!checking,
    });
    if (!gate.run) return;
    lastCheck = gate.lastCheck;
    const ticket = ++sequence;
    change({ checking: true, otaFailure: undefined, apkStatus: manual ? 'checking' : state().apkStatus });
    const perform = Effect.gen(function*() {
      const reply = yield* native('check', () => host.call<unknown>('check', channel, { timeout: 35_000 })).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.NullishOr(updateSchema))),
        Effect.result,
      );
      const apkFailed = Result.isFailure(reply);
      const update = apkFailed ? null : reply.success;
      if (ticket !== sequence) return;
      if (!update && channel === installedChannel && !ready) {
        yield* stageInterface(ticket, manual).pipe(Effect.catchTag('NativeFailure', () => Effect.sync(() => {
          if (manual && ticket === sequence) change({ otaFailure: 'check' });
        })));
        if (ticket !== sequence) return;
      }
      const prefetchAllowed = !!update && channel === installedChannel && autoDownload() && (yield* canPrefetch);
      if (ticket !== sequence) return;
      const outcome = runUpdater({
        op: 'checkOutcome',
        manual,
        channel,
        installedChannel,
        update: update ?? null,
        previous: previous ?? null,
        ready: !!ready,
        prompt: !!state().prompt,
        apkFailed,
        autoDownloadEnabled: autoDownload(),
        prefetchAllowed,
        otaFailure: state().otaFailure ?? null,
        stagedBuild: state().stagedBuild ?? null,
      });
      if (outcome.action === 'fail') return yield* Effect.fail('checkFailed' as const);
      if (outcome.action === 'keep') {
        change({ apkStatus });
        return;
      }
      const next = outcome.update === null
        ? undefined
        : { ...outcome.update, notes: outcome.update.notes ?? undefined };
      change({
        update: next,
        ready: outcome.ready,
        prompt: outcome.prompt,
        retry: outcome.retry,
        apkStatus: outcome.apkStatus ?? undefined,
      });
      if (outcome.installAutomatic) yield* installJob(true);
    });
    yield* perform.pipe(
      Effect.catch(() => Effect.sync(() => {
        if (ticket === sequence && manual) change({ apkStatus: 'checkFailed' });
      })),
      Effect.ensuring(Effect.sync(() => {
        if (ticket === sequence) change({ checking: false });
      })),
    );
  });
  function checkRelease(manual = true) {
    launch(check(manual));
  }
  function selectChannel(id: string) {
    const decision = runUpdater({
      op: 'channelSelect',
      requested: id,
      installed: installedChannel,
      current: state().channel,
      updating: !!state().updating,
      downloadingBuild: state().downloadingBuild ?? null,
      lastCheck,
    });
    if (!decision.run) return;
    lastCheck = decision.lastCheck;
    change({
      channel: decision.channel,
      update: undefined,
      prompt: false,
      ready: false,
      checking: false,
      retry: false,
      apkStatus: undefined,
    });
    checkRelease();
  }
  function restoreChannel() {
    if (state().channel !== installedChannel && !state().updating) selectChannel(installedChannel);
  }
  const installJob = Effect.fnUntraced(function*(prepare: boolean): Effect.fn.Return<void> {
    const { update, updating, ready, channel } = state();
    if (!update || updating) return;
    sequence++;
    const start = runUpdater({ op: 'installStart', ready: !!ready });
    change({
      updating: start.updating,
      checking: start.checking,
      progress: start.progress,
      retry: start.retry,
      apkStatus: start.apkStatus,
    });
    const finish = (outcome: 'prepared' | 'current' | 'permission' | 'downloaded' | 'failed') =>
      runUpdater({ op: 'installOutcome', outcome, prepare, pageIsUpdates: state().page === 'updates' });
    const result = yield* native('install', () => host.call<unknown>(
      'install',
      { channel, version: update.version, prepare },
      { timeout: 300_000 },
    )).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Literals(['prepared', 'current', 'permission', 'ready']))),
      Effect.catchTag(['NativeFailure', 'SchemaError'], () => Effect.succeed('failed' as const)),
    );
    const done = finish(result === 'ready' ? 'downloaded' : result);
    if (result !== 'failed') {
      change({
        ready: done.ready,
        apkStatus: done.apkStatus ?? undefined,
        retry: done.retry,
        update: done.clearUpdate ? undefined : update,
        prompt: done.clearPrompt ? false : state().prompt,
      });
    } else {
      change({ ready: done.ready, apkStatus: done.apkStatus ?? undefined, retry: done.retry });
    }
    change({ updating: false, progress: undefined });
    // Keep the requested APK until Android returns from the install-permission screen.
    if (done.restoreChannel) restoreChannel();
    if (done.recheck) yield* check(true);
  });
  return { checkRelease, selectChannel, restoreChannel, install: (prepare = false) => launch(installJob(prepare)) };
}
