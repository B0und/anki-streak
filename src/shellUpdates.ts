import { Clock, Effect, Result } from 'effect';
import type { State } from '../native-shell/state';
import {
  cancelled,
  checkAppUpdate,
  checkPackageUpdate,
  downloadAppUpdate,
  downloadPackageUpdate,
  installAppUpdate,
  installedChannel as installedShellChannel,
  permissionRequired,
  retryUpdateFailure,
  runUpdateJob,
  type UpdaterFailure,
} from './updater';

const CHECK_INTERVAL_MS = 300_000;

interface UpdatePlatform {
  state: () => State;
  change: (patch: Partial<State>) => void;
  installedChannel: State['channel'];
  build: () => number;
  unmetered: () => boolean;
  skipPackages: () => boolean;
  rejectedBuild: () => number;
  launch: (work: Effect.Effect<void>) => void;
}

export function makeUpdates({
  state,
  change,
  installedChannel: fallbackChannel,
  build,
  unmetered,
  skipPackages,
  rejectedBuild,
  launch,
}: UpdatePlatform) {
  const installedChannel = installedShellChannel(fallbackChannel);
  let lastCheck = 0;
  let sequence = 0;
  const autoDownload = () => state().prefs.autoDownload !== 'off';

  const handleApkFailure = (error: UpdaterFailure, prepare: boolean, ticket: number) => {
    if (ticket !== sequence) return;
    if (cancelled(error)) {
      change({ updating: false, progress: undefined, apkStatus: undefined });
      return;
    }
    if (permissionRequired(error)) {
      change({
        updating: false,
        progress: undefined,
        ready: true,
        retry: false,
        apkStatus: 'permission',
      });
      return;
    }
    change({
      updating: false,
      progress: undefined,
      ready: false,
      retry: !prepare,
      apkStatus: 'updateFailed',
    });
  };

  const installApk = Effect.fnUntraced(function*(prepare: boolean, ticket: number) {
    const snapshot = state();
    const update = snapshot.update;
    if (!update || ticket !== sequence) return;
    change({
      updating: true,
      checking: false,
      progress: 0,
      retry: false,
      apkStatus: snapshot.ready ? 'verifyingUpdate' : 'downloading',
    });
    const operation = Effect.gen(function*() {
      if (!snapshot.ready) {
        const clock = yield* Clock.Clock;
        const startedAt = clock.currentTimeMillisUnsafe();
        let knownTotal = update.size;
        const downloaded = yield* downloadAppUpdate((progress) => {
          if (ticket !== sequence) return;
          const total = progress.total ?? knownTotal;
          if (progress.total !== null && progress.total !== undefined) knownTotal = progress.total;
          const size = Math.max(total ?? progress.received, progress.received);
          const percent = total !== undefined && total > 0
            ? Math.min(100, Math.floor((progress.received * 100) / total))
            : 0;
          const elapsed = Math.max(1, clock.currentTimeMillisUnsafe() - startedAt);
          const speed = Math.round((progress.received * 1000) / elapsed);
          const complete = progress.total !== null && progress.total !== undefined && progress.received >= progress.total;
          const patch: Partial<State> = {
            progress: percent,
            apkStatus: complete
              ? 'verifyingUpdate'
              : { received: progress.received, size, speed },
          };
          const current = state().update;
          if (current && progress.total !== null && progress.total !== undefined && current.size !== progress.total) {
            patch.update = { ...current, size: progress.total };
          }
          change(patch);
        }).pipe(Effect.result);
        if (ticket !== sequence) return;
        if (Result.isFailure(downloaded)) {
          handleApkFailure(downloaded.failure, prepare, ticket);
          return;
        }
      }
      if (prepare) {
        change({
          updating: false,
          progress: undefined,
          ready: true,
          retry: false,
          apkStatus: 'prepared',
        });
        return;
      }
      change({ progress: 100, apkStatus: 'verifyingUpdate' });
      const installed = yield* installAppUpdate().pipe(Effect.result);
      if (ticket !== sequence) return;
      if (Result.isFailure(installed)) {
        handleApkFailure(installed.failure, false, ticket);
        return;
      }
      change({
        updating: false,
        progress: undefined,
        ready: true,
        retry: false,
        apkStatus: 'downloaded',
      });
    });
    yield* operation.pipe(
      Effect.ensuring(Effect.sync(() => {
        if (ticket === sequence) change({ updating: false, progress: undefined });
      })),
    );
  });

  const check = Effect.fnUntraced(function*(manual: boolean): Effect.fn.Return<void> {
    const current = state();
    if (current.updating || current.checking || current.downloadingBuild !== undefined) return;
    if (!manual && !current.connected) return;
    const now = yield* Clock.currentTimeMillis;
    if (
      !manual &&
      (current.channel !== installedChannel || now - lastCheck < CHECK_INTERVAL_MS)
    ) {
      return;
    }
    const ticket = ++sequence;
    if (current.channel === installedChannel) lastCheck = now;
    const previous = current.update;
    const savedStatus = current.apkStatus;
    change({
      checking: true,
      otaFailure: undefined,
      apkStatus: manual ? 'checking' : savedStatus,
    });
    const perform = Effect.gen(function*() {
      const reply = yield* checkAppUpdate(current.channel).pipe(Effect.result);
      if (ticket !== sequence) return;
      if (Result.isFailure(reply)) {
        change({ apkStatus: manual ? 'checkFailed' : savedStatus });
        return;
      }
      const update = reply.success;
      const same = update !== null && previous !== undefined
        && previous.version === update.version && previous.url === update.url;
      const automatic = update !== null && update.canInstall
        && current.channel === installedChannel && autoDownload() && unmetered();
      if ((update === null && current.ready) || (same && current.ready) || (!manual && same && !automatic)) {
        change({ apkStatus: savedStatus });
        return;
      }
      if (
        update === null &&
        current.channel === installedChannel &&
        current.channel === 'stable' &&
        installedChannel === 'stable' &&
        !current.ready &&
        !skipPackages()
      ) {
        const allowed = manual || (autoDownload() && unmetered());
        if (allowed) {
          const packageReply = yield* checkPackageUpdate().pipe(Effect.result);
          if (ticket !== sequence) return;
          if (Result.isFailure(packageReply)) {
            if (manual) change({ otaFailure: 'check' });
          } else {
            const pkg = packageReply.success;
            if (
              pkg !== null &&
              pkg.build > Math.max(build(), state().stagedBuild ?? 0, rejectedBuild())
            ) {
              change({ downloadingBuild: pkg.build });
              const downloaded = yield* downloadPackageUpdate().pipe(
                Effect.result,
                Effect.ensuring(Effect.sync(() => {
                  if (ticket === sequence) change({ downloadingBuild: undefined });
                })),
              );
              if (ticket !== sequence) return;
              if (Result.isSuccess(downloaded)) {
                change({ stagedBuild: pkg.build, restartPrompt: true, otaFailure: undefined });
              } else if (manual) {
                change({ otaFailure: 'download' });
              }
            }
          }
        }
      }
      if (update !== null) {
        const next = {
          version: update.version,
          notes: update.notes ?? undefined,
          size: same ? previous?.size : undefined,
          url: update.url,
          canInstall: update.canInstall,
        };
        const prompt = current.channel === installedChannel && (!same || !!state().prompt);
        change({ update: next, ready: false, prompt, retry: false, apkStatus: undefined });
        if (automatic) yield* installApk(true, ticket);
        return;
      }
      const failedOta = state().otaFailure !== undefined;
      const staged = state().stagedBuild !== undefined;
      const apkStatus = failedOta || staged || !manual
        ? undefined
        : current.channel === installedChannel
          ? 'upToDate' as const
          : current.channel === 'beta'
            ? 'noBeta' as const
            : 'noStable' as const;
      change({ update: undefined, ready: false, prompt: false, retry: false, apkStatus });
    });
    yield* perform.pipe(
      Effect.catch(() => Effect.sync(() => {
        if (ticket !== sequence) return;
        change({ apkStatus: manual ? 'checkFailed' : savedStatus });
      })),
      Effect.ensuring(Effect.sync(() => {
        if (ticket !== sequence) return;
        change({ checking: false });
        if (
          state().page !== 'updates' &&
          state().channel !== installedChannel &&
          !state().updating
        ) {
          restoreChannel();
        }
      })),
    );
  });

  function checkRelease(manual = true) {
    launch(check(manual));
  }

  function selectChannel(id: string) {
    const requested: State['channel'] = id === 'beta' ? 'beta' : 'stable';
    const current = state();
    if (
      current.updating ||
      current.checking ||
      current.downloadingBuild !== undefined ||
      current.channel === requested
    ) {
      return;
    }
    lastCheck = requested === installedChannel ? lastCheck : 0;
    change({
      channel: requested,
      update: undefined,
      prompt: false,
      ready: false,
      checking: false,
      retry: false,
      apkStatus: undefined,
      otaFailure: undefined,
    });
    checkRelease();
  }

  function restoreChannel() {
    const current = state();
    if (current.channel !== installedChannel && !current.updating && !current.checking) {
      selectChannel(installedChannel);
    }
  }

  const installJob = Effect.fnUntraced(function*(prepare: boolean): Effect.fn.Return<void> {
    const current = state();
    if (!current.update || current.updating || current.checking) return;
    const ticket = ++sequence;
    yield* installApk(prepare, ticket);
  });

  return {
    checkRelease,
    selectChannel,
    restoreChannel,
    install: (prepare = false) => launch(installJob(prepare)),
  };
}

export function startUpdateJob(input: unknown, report: (ok: boolean) => void) {
  Effect.runFork(runUpdateJob(input).pipe(
    Effect.match({
      onSuccess: () => report(true),
      onFailure: (error) => {
        const retry = retryUpdateFailure(error);
        Effect.runSync(Effect.logWarning('Update job failed', {
          operation: error.operation,
          ...(error.code === undefined ? null : { code: error.code }),
          retry,
        }));
        // The host reschedules the job when `ok` is false; permanent failures
        // report ok so Android waits for the periodic job instead.
        report(!retry);
      },
    }),
  ));
}
