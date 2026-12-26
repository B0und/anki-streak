// @effect-diagnostics unstableApiUsage:off -- Pinned Bun filesystem for deployment verification.
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { Effect, FileSystem, Option, Schedule, Schema } from 'effect';
import { capture, download, ReleaseError, run } from './command';
import { packageAssetName, readOtaManifest, verifyInterface, versionedApkName } from './manifest';
import { artifactBaseUrl, nshMetadataSchema, parseVersion, releaseMetadata, stableFeedUrl, updatedMetadataText } from './metadata';
import { downloadManifests, nativeInputs, releaseOta } from './ota';
import type { ReleaseTrack } from './tracks';

const git = (...args: string[]) => capture(['git', ...args]);
const backend = (...args: string[]) => ['bash', 'release/backend.sh', ...args];
const shared = ['src/agentPolicy.ts', 'src/agentProtocol.ts', 'src/friendsProtocol.ts', 'src/themes.ts'];
const server = ['server', ':(exclude)server/e2e', ':(exclude)server/*.md'];
const app = [
  ...nativeInputs, 'src', 'native-shell', 'lingui.config.ts', 'tsconfig.json',
  ':(exclude)src/desktopMessages.ts', ':(exclude)src/locales/*/desktop.*',
];
type RuntimePin = { file: string; version: string };
type RuntimePinSpec = { file: string; pattern: RegExp; label?: string; optional?: boolean };
const allMatches = (pattern: RegExp, text: string) =>
  [...text.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'))];
const nshBuildPath = /\.nsh-build['"]?\s*(?:,\s*['"]|\/)([^'"\s,/)]+)/;
const minRuntime = /['"]--min-runtime['"]\s*,\s*['"]([^'"]+)['"]/;
const appRuntimePins: RuntimePinSpec[] = [
  { file: 'host/build.gradle', pattern: /\.nsh-build\/([^/'"\s]+)\/(?:nsh\/bin\/nsh|maven\/com\/longbridge\/nsh\/)/ },
  { file: 'tools/nsh/install.ts', pattern: /\bconst\s+version\s*=\s*['"]([^'"]+)['"]/, optional: true },
];
// release/ is kept at HEAD during rollback, and package.json scripts are not restored with its dependencies.
const releaseRuntimePins: RuntimePinSpec[] = [
  { file: 'release/cli.ts', pattern: nshBuildPath },
  { file: 'release/cli.ts', pattern: minRuntime, label: 'release/cli.ts --min-runtime', optional: true },
  { file: 'release/ota.ts', pattern: nshBuildPath },
  { file: 'release/ota.ts', pattern: minRuntime, label: 'release/ota.ts --min-runtime', optional: true },
  { file: 'release/manifest.ts', pattern: /(?:nshRuntimeVersion|runtimeVersion)\s*=\s*['"]([^'"]+)['"]/, optional: true },
  { file: 'package.json', pattern: nshBuildPath },
];
const head = git('rev-parse', 'HEAD');
const changed = (from: string, to: string, paths: string[]) =>
  git('diff', '--name-only', from, to, '--', ...paths).pipe(Effect.map(Boolean));
const dependencies = Schema.fromJsonString(Schema.Struct({
  dependencies: Schema.Record(Schema.String, Schema.String),
  devDependencies: Schema.Record(Schema.String, Schema.String),
}));
const packages = (ref: string) => git('show', ref + ':package.json').pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(dependencies)),
);
const metadata = (ref: string, track: ReleaseTrack) => git('show', ref + ':' + track.metadata).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))),
);

const runtimePins = Effect.fn('Deploy.runtimePins')(function*(ref: string, specs: RuntimePinSpec[]) {
  const pins: RuntimePin[] = [];
  for (const spec of specs) {
    const text = yield* Effect.option(git('show', ref + ':' + spec.file));
    const versions = Option.isNone(text)
      ? []
      : allMatches(spec.pattern, text.value).flatMap((match) => match[1] ? [match[1]] : []);
    if (!versions.length) {
      if (spec.optional) continue;
      return yield* new ReleaseError({ message: `Cannot read the NSH runtime pin from ${spec.file} at ${ref}.` });
    }
    for (const version of versions) pins.push({ file: spec.label ?? spec.file, version });
  }
  return pins;
});

const describePins = (pins: RuntimePin[]) => pins.map((pin) => `${pin.file}=${pin.version}`).join(', ');

const runtimeVersion = Effect.fn('Deploy.runtimeVersion')(function*(label: string, pins: RuntimePin[]) {
  const first = pins[0];
  if (!first || pins.some((pin) => pin.version !== first.version)) {
    return yield* new ReleaseError({
      message: `${label} has conflicting NSH runtime pins (${describePins(pins)}). Fix the pins before rollback; no files or backend were changed.`,
    });
  }
  return first.version;
});

type Deployment = { number: number; source: string; backend: string; version: string; build: number };

const history = Effect.fn('Deploy.history')(function*(track: ReleaseTrack) {
  const refs = yield* git('ls-remote', '--refs', 'origin', 'refs/tags/deploy/*');
  const latest = [...refs.matchAll(/^([a-f0-9]{40})\s+refs\/tags\/deploy\/(\d+)$/gm)]
    .map((match) => ({ object: String(match[1]), number: Number(match[2]) }))
    .sort((a, b) => b.number - a.number).slice(0, 2);
  if (latest.length) {
    yield* git('fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', ...latest.map((tag) => tag.object));
  }
  return yield* Effect.forEach(latest, ({ object, number }) => Effect.gen(function*() {
    const source = yield* git('rev-parse', object + '^{commit}');
    const revision = /^Backend: ([a-f0-9]{40})$/m.exec(yield* git('cat-file', 'tag', object))?.[1];
    if (!revision) return yield* new ReleaseError({ message: 'Missing backend revision in deploy/' + number });
    const { version, build } = yield* metadata(source, track);
    return { number, source, backend: revision, version, build };
  }));
});

const record = Effect.fn('Deploy.record')(function*(number: number, source: string, revision: string) {
  const tag = 'deploy/' + number;
  yield* git('tag', '-a', tag, source, '-m', 'Backend: ' + revision);
  yield* run(['git', 'push', '--atomic', 'origin', 'HEAD:refs/heads/main', 'refs/tags/' + tag]).pipe(
    Effect.onError(() => git('tag', '-d', tag).pipe(Effect.orDie)),
  );
});

const liveApp = Effect.fn('Deploy.liveApp')(function*(track: ReleaseTrack) {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped();
  const tag = yield* capture(['gh', 'release', 'view', '--json', 'tagName', '--jq', '.tagName']);
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) return yield* new ReleaseError({ message: 'Unexpected stable release ' + tag });
  const base = yield* metadata('refs/tags/' + tag, track);
  yield* downloadManifests(`${artifactBaseUrl(tag)}/latest.json`, dir);
  return (yield* readOtaManifest(dir, { ...base, tag })).package;
}, Effect.scoped);

const normalizeUpdaterUrl = (track: ReleaseTrack, data: typeof nshMetadataSchema.Type) => {
  const legacy = `${artifactBaseUrl(`${track.tagPrefix}${data.version}`)}/latest.json`;
  return data.updater.url === legacy ? stableFeedUrl : data.updater.url;
};
const settings = (track: ReleaseTrack, data: typeof nshMetadataSchema.Type) => {
  const updater = { ...data.updater, url: normalizeUpdaterUrl(track, data) };
  return { ...data, build: 0, version: '', updater };
};

const backendChanged = Effect.fn('Deploy.backendChanged')(function*(running: string, target: string) {
  return (yield* changed(running, target, [...server, ...shared, 'bun.lock']))
    || !isDeepStrictEqual((yield* packages(running)).dependencies, (yield* packages(target)).dependencies);
});

const plan = Effect.fn('Deploy.plan')(function*(track: ReleaseTrack, current: Deployment, running: string, target: string, targetBackend: string) {
  const deps = yield* packages(target);
  const deploy = yield* backendChanged(running, targetBackend);
  const apk = (yield* changed(current.source, target, nativeInputs))
    || !isDeepStrictEqual(yield* packages(current.source), deps)
    || !isDeepStrictEqual(settings(track, yield* metadata(current.source, track)), settings(track, yield* metadata(target, track)));
  const ota = yield* changed(current.source, target, [...app, ':(exclude)' + track.metadata]);
  return { backend: deploy, app: apk ? 'apk' : ota ? 'ota' : 'skip' } as const;
});

const restore = Effect.fn('Deploy.restore')(function*(track: ReleaseTrack, previous: Deployment, current: Deployment, changes: Effect.Success<ReturnType<typeof plan>>) {
  const fs = yield* FileSystem.FileSystem;
  if (changes.app !== 'skip') {
    const prior = yield* git('show', previous.source + ':' + track.metadata);
    const release = yield* releaseMetadata(yield* parseVersion(current.version), track.tagPrefix);
    const text = yield* updatedMetadataText(prior, { ...release, build: current.build }, 'nsh', track.applicationId);
    yield* git('restore', '--source=' + previous.source, '--staged', '--worktree', '--', ...app);
    if (!isDeepStrictEqual(yield* packages('HEAD'), yield* packages(previous.source))) {
      const manifest = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));
      const local = yield* Schema.decodeUnknownEffect(manifest)(yield* fs.readFileString('package.json'));
      yield* fs.writeFileString('package.json', JSON.stringify({ ...local, ...yield* packages(previous.source) }, null, 2) + '\n');
      yield* git('add', '--', 'package.json');
    }
    yield* fs.writeFileString(track.metadata, text);
    yield* git('add', '--', track.metadata);
  }
  if (changes.backend) yield* git('restore', '--source=' + previous.backend, '--staged', '--worktree', '--', 'server');
  yield* git('commit', '-m', 'Restore deploy/' + previous.number + ' from deploy/' + current.number);
  if (changes.app === 'apk') yield* run(['bun', 'install', '--frozen-lockfile']);
});

export const requireCurrentBackend = Effect.fn('Deploy.requireCurrentBackend')(function*() {
  const running = yield* capture(backend('revision'));
  if (yield* backendChanged(running, 'HEAD')) {
    return yield* new ReleaseError({ message: 'Backend changes are pending. Use auto --publish to deploy them first.' });
  }
  yield* run(backend('health'));
});

const waitForApk = Effect.fn('Deploy.verifyApk')(function*(track: ReleaseTrack) {
  const fs = yield* FileSystem.FileSystem;
  const data = yield* metadata('HEAD', track);
  const tag = track.tagPrefix + data.version;
  const dir = join('dist', tag);
  const staging = (yield* fs.readFileString(join(dir, 'staging.txt'))).trim();
  const id = yield* capture(['gh', 'run', 'list', '--workflow', 'publish-release.yml', '--commit', staging,
    '--json', 'databaseId', '--jq', '.[0].databaseId // empty']).pipe(
    Effect.filterOrFail((value) => /^\d+$/.test(value), () => new ReleaseError({ message: 'Waiting for signed APK workflow' })),
    Effect.retry({ times: 15, schedule: Schedule.spaced('4 seconds') }),
  );
  yield* run(['gh', 'run', 'watch', id, '--exit-status']);
  const remote = yield* fs.makeTempDirectoryScoped();
  const releaseTag = `${track.tagPrefix}${data.version}`;
  const base = artifactBaseUrl(releaseTag);
  const versioned = versionedApkName(track.apk, data.version);
  const pkg = packageAssetName(data.build);
  for (const file of [track.apk, versioned, pkg, 'latest.json', 'latest.json.sig', 'SHA256SUMS.txt']) {
    yield* download(`${base}/${file}`, join(remote, file), 300);
    if (file !== 'SHA256SUMS.txt') yield* run(['cmp', join(remote, file), join(dir, file)]);
  }
  yield* run(['bash', '-ec', 'cd "$1" && sha256sum -c SHA256SUMS.txt', 'verify', remote]);
  yield* verifyInterface(remote, { ...data, tag: releaseTag }, track.apk);
}, Effect.scoped);

const describe = (item: Deployment) =>
  `${item.number ? 'deploy/' + item.number : 'untagged'}  v${item.version}  NSH ${item.build}  source ${item.source}  backend ${item.backend}`;

export const deploy = Effect.fn('Deploy.run')(function*<E, R>(
  track: ReleaseTrack, action: 'auto' | 'status' | 'rollback', publish: boolean,
  resume: string | undefined, publishApk: (notes: string) => Effect.Effect<void, E, R>,
) {
  const fs = yield* FileSystem.FileSystem;
  const source = yield* head;
  if (track.id !== 'anki-streak' || (publish && action === 'status') || (resume && (!publish || action !== 'auto'))) {
    return yield* new ReleaseError({ message: 'Use status, auto or rollback for the stable app. Only auto --publish accepts --resume.' });
  }
  if (publish) {
    if ((yield* git('branch', '--show-current')) !== 'main') {
      return yield* new ReleaseError({ message: 'Deploy from main.' });
    }
    const dirty = yield* git('status', '--porcelain', '--untracked-files=all');
    if (dirty && !(resume && dirty === 'M ' + track.metadata)) {
      return yield* new ReleaseError({ message: 'Commit or stash all changes before deployment.' });
    }
    yield* git('fetch', '--quiet', 'origin', 'main:refs/remotes/origin/main');
    yield* git('merge-base', '--is-ancestor', 'origin/main', source);
    const lock = 'refs/tags/deploy-lock';
    const owner = yield* git('commit-tree', 'HEAD^{tree}', '-p', source, '-m', 'Deployment lock ' + crypto.randomUUID());
    yield* Effect.acquireRelease(
      git('push', '--force-with-lease=' + lock + ':', 'origin', owner + ':' + lock),
      () => git('push', '--force-with-lease=' + lock + ':' + owner, 'origin', ':' + lock).pipe(Effect.orDie),
    );
  }
  const [last, previous] = yield* history(track);
  if (last) process.stdout.write(`Current   ${describe(last)}\nPrevious  ${previous ? describe(previous) : 'none recorded'}\n`);
  const live = yield* liveApp(track);
  const running = yield* capture(backend('revision'));
  let current = last;
  if (!current) {
    const initial = yield* git('log', '-1', '--format=%H', '-G', '"build":[[:space:]]*' + live.build + '[,[:space:]]', '--', track.metadata);
    if (!initial) {
      return yield* new ReleaseError({ message: 'Cannot locate the published build in main. Fetch the complete release history.' });
    }
    const data = yield* metadata(initial, track);
    if (!isDeepStrictEqual((yield* packages(initial)).dependencies, (yield* packages(running)).dependencies)
      || data.version !== live.version || data.build !== live.build || (yield* changed(initial, running, [...shared, 'bun.lock']))) {
      return yield* new ReleaseError({ message: 'Cannot verify a consistent initial app and backend snapshot.' });
    }
    current = { number: 0, source: initial, backend: running, version: live.version, build: live.build };
  }
  const drift = live.build !== current.build || live.version !== current.version;
  if (!last) process.stdout.write(`Current   ${describe(current)}\nPrevious  none recorded\n`);
  if (drift || running !== current.backend) {
    process.stdout.write(`Live      v${live.version}  NSH ${live.build}  backend ${running} (differs from deployment history)\n`);
  }
  const rollback = action === 'rollback';
  if (rollback && !previous) {
    return yield* new ReleaseError({ message: 'No previous deployment recorded. Rollback requires two deployment snapshots.' });
  }
  const restoreTo = rollback ? previous : undefined;
  if (publish && last) yield* git('merge-base', '--is-ancestor', last.source, source);
  const localApp = yield* metadata(source, track);
  const deployedApp = yield* metadata(current.source, track);
  if (publish && (localApp.version !== current.version || localApp.build !== current.build
    || normalizeUpdaterUrl(track, localApp) !== normalizeUpdaterUrl(track, deployedApp))) {
    return yield* new ReleaseError({ message: 'Keep the deployed app version, updater URL and build in HEAD. The publisher manages release numbering.' });
  }
  const pending = yield* plan(track, current, running, source, source);
  if (restoreTo && (pending.app !== 'skip' || pending.backend || running !== current.backend || drift)) {
    return yield* new ReleaseError({ message: 'Resolve pending product changes or an incomplete deployment before rollback.' });
  }
  const next = restoreTo ? yield* plan(track, current, running, restoreTo.source, restoreTo.backend) : pending;
  if (restoreTo && next.app !== 'skip') {
    const restoredPins = yield* runtimePins(restoreTo.source, appRuntimePins);
    const toolingPins = yield* runtimePins(source, releaseRuntimePins);
    const restoredRuntime = yield* runtimeVersion('Restored app deploy/' + restoreTo.number, restoredPins);
    const toolingRuntime = yield* runtimeVersion('Current release tooling', toolingPins);
    if (restoredRuntime !== toolingRuntime) {
      return yield* new ReleaseError({
        message: `Cannot roll back the app to deploy/${restoreTo.number}: the restored app uses NSH ${restoredRuntime} (${describePins(restoredPins)}) while current release tooling stays pinned to NSH ${toolingRuntime} (${describePins(toolingPins)}). Publishing would mix runtimes between the APK and OTA manifest. Roll forward with a compatible NSH ${toolingRuntime} app release instead; same-runtime app rollback and backend-only rollback of deployments sharing this app snapshot remain available.`,
      });
    }
  }
  if (restoreTo) process.stdout.write('Restore   deploy/' + restoreTo.number + '\n');
  process.stdout.write(`Backend   ${next.backend ? 'deploy' : 'skip'}\nApp       ${next.app}\n`);
  if (!publish) {
    if (yield* git('status', '--porcelain')) process.stdout.write('Plan uses committed HEAD only. Working tree changes are excluded.\n');
    return;
  }
  if (drift && !resume) {
    return yield* new ReleaseError({ message: 'Published app differs from deployment history. Verify and reconcile the release before continuing.' });
  }
  if (resume && next.app !== 'ota') return yield* new ReleaseError({ message: 'No pending OTA to resume.' });
  let number = current.number;
  if (!last) {
    yield* run(backend('health'));
    yield* record(++number, current.source, current.backend);
  }
  if (!next.backend && next.app === 'skip' && current.backend === running) return;
  if (restoreTo) {
    if ((yield* head) !== source || (yield* git('status', '--porcelain'))) {
      return yield* new ReleaseError({ message: 'Working tree changed during planning. Rollback stopped before restoring files.' });
    }
    yield* restore(track, restoreTo, current, next);
  }
  const candidate = yield* head;
  if (!restoreTo && candidate !== source) {
    return yield* new ReleaseError({ message: 'Source changed during deployment.' });
  }
  if (restoreTo) {
    const restored = yield* plan(track, current, running, candidate, candidate);
    if (!isDeepStrictEqual(restored, next)) {
      return yield* new ReleaseError({ message: 'Restored source does not match the rollback plan.' });
    }
  }
  if (next.backend) {
    yield* run(['bun', 'run', 'effect-tsgo', 'tsrs', '--noEmit', '-p', 'server/tsconfig.json']);
    yield* run(['bun', 'run', 'check:friends']);
    if ((yield* head) !== candidate || (yield* git('status', '--porcelain'))) {
      return yield* new ReleaseError({ message: 'Source changed during checks.' });
    }
    yield* run(['git', 'push', 'origin', candidate + ':refs/heads/main']);
    yield* run(backend('deploy', running, candidate));
  }
  const revision = yield* capture(backend('revision'));
  if (revision !== (next.backend ? candidate : running)) {
    return yield* new ReleaseError({ message: 'Unexpected production backend revision.' });
  }
  yield* run(backend('health'));
  if ((yield* head) !== candidate) {
    return yield* new ReleaseError({ message: 'Source changed while verifying the backend.' });
  }
  if (next.app === 'ota') {
    yield* releaseOta(track, { publish: true, skipChecks: false, dryRun: false, resume });
    yield* git('commit', '-m', 'Publish interface for deploy/' + (number + 1), '--', track.metadata);
  } else if (next.app === 'apk') {
    const dir = yield* fs.makeTempDirectoryScoped();
    const notes = join(dir, 'notes.md');
    yield* fs.writeFileString(notes, restoreTo ? 'Restore deployment ' + restoreTo.number : yield* git('log', '--format=%s', current.source + '..HEAD'));
    yield* publishApk(notes);
    yield* waitForApk(track);
  }
  const deployed = yield* head;
  if (yield* changed(candidate, deployed, [...app, 'server', 'package.json', ':(exclude)' + track.metadata])) {
    return yield* new ReleaseError({ message: 'Product source changed during app publication.' });
  }
  const actual = yield* liveApp(track);
  const local = yield* metadata(deployed, track);
  if (actual.build !== local.build || actual.version !== local.version || (yield* capture(backend('revision'))) !== revision) {
    return yield* new ReleaseError({ message: 'Live versions changed. Deployment was not recorded.' });
  }
  yield* run(backend('health'));
  yield* record(++number, deployed, revision);
  process.stdout.write(`Verified deploy/${number} on ${local.updater.url.split('/download/')[0]}/tag/v${actual.version}\n`);
}, Effect.scoped);
