// @effect-diagnostics unstableApiUsage:off -- Pinned Effect filesystem for scoped OTA staging.
import { capture, ReleaseError, run, download } from './command';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect, FileSystem, Schedule, Schema } from 'effect';
import {
  checksumText,
  releaseEnvironment,
  signApk,
  verifyApk,
  verifySigningFiles,
  type Environment,
} from './apk';
import {
  artifactBaseUrl,
  interfaceBuildScheme,
  interfaceRevisionForBuild,
  nextBuildForVersion,
  nshMetadataSchema,
  parseVersion,
  releaseMetadata,
  tagsForTrack,
  versionCodeFor,
} from './metadata';
import {
  packageAssetName,
  readOtaManifest,
  verifyApkUpdaterConfig,
  verifyInterface,
  versionedApkName,
} from './manifest';
import type { ReleaseTrack } from './tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = 'B0und/anki-streak';
const cli = join(root, '.nsh-build/0.11.0/nsh/bin/nsh');
const trust = join(homedir(), '.config/anki-streak/signing/nsh');
const manifests = ['latest.json', 'latest.json.sig'];
const releaseSchema = Schema.Struct({
  tagName: Schema.String,
  isDraft: Schema.Boolean,
  isPrerelease: Schema.Boolean,
  url: Schema.String,
  assets: Schema.Array(Schema.Struct({ name: Schema.String, digest: Schema.NullishOr(Schema.String) })),
});
const packageDependencies = Schema.Struct({
  dependencies: Schema.Record(Schema.String, Schema.String),
  devDependencies: Schema.Record(Schema.String, Schema.String),
});

const readMetadata = Effect.fn('Release.readMetadata')(function*(file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))(yield* fs.readFileString(file));
});

const currentRelease = Effect.fn('Release.currentRelease')(function*(track: ReleaseTrack, tag: string, resuming = false) {
  const releases = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.Struct({ tagName: Schema.String }))))(
    yield* capture(['gh', 'release', 'list', '--repo', repo, '--exclude-drafts', '--exclude-pre-releases',
      '--limit', '1000', '--json', 'tagName']),
  );
  const tags = tagsForTrack(track.tagPrefix, releases.map((release) => release.tagName))
    .sort((a, b) => Bun.semver.order(a.slice(track.tagPrefix.length), b.slice(track.tagPrefix.length)));
  assert.equal(tags.at(-1), tag, `OTA must target the track's newest published stable release (${tags.at(-1)}).`);
  const release = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(releaseSchema))(
    yield* capture(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease,url,assets']),
  );
  assert(!release.isDraft && !release.isPrerelease && release.tagName === tag, 'OTA requires a public stable release.');
  assert(release.assets.some((asset) => /^interface(?:-\d+)?\.nshpkg$/.test(asset.name)),
    `Release ${tag} is missing an interface package.`);
  for (const name of (resuming ? [] : [track.apk, 'SHA256SUMS.txt', ...manifests])) {
    assert(release.assets.some((asset) => asset.name === name), `Release ${tag} is missing ${name}.`);
  }
  return release;
});

function assetBuilds(release: typeof releaseSchema.Type, version: string) {
  return release.assets.flatMap(({ name }) => {
    const match = /^interface-(\d+)\.nshpkg$/.exec(name);
    if (!match) return [];
    const build = Number(match[1]);
    assert.notEqual(interfaceRevisionForBuild(version, build), null, `Asset ${name} is outside this version's build range.`);
    return [build];
  });
}

const verifyPackage = Effect.fn('Release.verifyPackage')(function*(dir: string, metadataFile: string, track: ReleaseTrack) {
  const fs = yield* FileSystem.FileSystem;
  const metadata = yield* readMetadata(metadataFile);
  const { packages } = yield* Schema.decodeUnknownEffect(Schema.Struct({ packages: Schema.Struct({ roots: Schema.Array(Schema.String) }) }))(
    metadata.updater,
  );
  assert(packages.roots.includes((yield* fs.readFileString(join(trust, 'root.pub'))).trim()), 'root.pub is not trusted by the released app.');
  const name = packageAssetName(metadata.build);
  yield* run([cli, 'verify', join(dir, name), '--root', join(trust, 'root.pub')]);
  yield* verifyInterface(dir, { ...metadata, tag: `${track.tagPrefix}${metadata.version}` }, track.apk);
});

const verifyPreparedApk = Effect.fn('Release.verifyPreparedApk')(function*(dir: string, metadataFile: string, track: ReleaseTrack, env: Environment) {
  const fs = yield* FileSystem.FileSystem;
  const metadata = yield* readMetadata(metadataFile);
  const apk = join(dir, track.apk);
  const versioned = join(dir, versionedApkName(track.apk, metadata.version));
  assert(yield* fs.exists(apk), `Prepared OTA is missing ${track.apk}.`);
  assert(yield* fs.exists(versioned), `Prepared OTA is missing ${versionedApkName(track.apk, metadata.version)}.`);
  const expected = { version: metadata.version, versionCode: yield* versionCodeFor(metadata.version) };
  yield* verifyApk(track, expected, env, apk);
  yield* verifyApk(track, expected, env, versioned);
  yield* verifyApkUpdaterConfig(apk, metadata);
  yield* verifyApkUpdaterConfig(versioned, metadata);
  const checksumFile = join(dir, 'SHA256SUMS.txt');
  assert(yield* fs.exists(checksumFile), 'Prepared OTA is missing SHA256SUMS.txt.');
  assert.equal(yield* fs.readFileString(checksumFile), yield* checksumText(apk, track.apk),
    'Prepared SHA256SUMS.txt does not match the signed APK.');
});

const verifyPrepared = Effect.fn('Release.verifyPrepared')(function*(dir: string, metadataFile: string, track: ReleaseTrack, env: Environment) {
  yield* verifyPackage(dir, metadataFile, track);
  yield* verifyPreparedApk(dir, metadataFile, track, env);
});

export const nativeInputs = [
  'crates', 'Cargo.toml', 'Cargo.lock', 'host', 'modules', 'assets', 'tools/nsh', 'bun.lock',
  'src/widgetSettings.ts', 'src/agentPolicy.ts', 'src/agentProtocol.ts', 'src/transport.ts', 'src/friendsProtocol.ts',
  'src/locales/en/widget.ts', 'src/locales/ru/widget.ts',
  'src/studyPolicy.ts', 'src/widgetCatalog.ts', 'src/widgetMessages.ts', 'src/widgetLayout.ts', 'src/character-palettes.ts', 'src/themes.ts',
];

export const downloadManifests = Effect.fn('Release.downloadManifests')(function*(url: string, dir: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(dir, { recursive: true });
  yield* Effect.forEach(manifests, (name) => download(new URL(name, url).href, join(dir, name)),
    { concurrency: 2, discard: true });
});

class PublicAssetMismatch extends Schema.TaggedError<PublicAssetMismatch>()('PublicAssetMismatch', {
  message: Schema.String,
}) {}

const verifyDownload = Effect.fn('Release.verifyDownload')(function*(
  url: string, remote: string, prepared: string, file: string, timeoutSeconds: number,
) {
  const fs = yield* FileSystem.FileSystem;
  const expected = Buffer.from(yield* fs.readFile(join(prepared, file)));
  const path = join(remote, file);
  yield* Effect.gen(function*() {
    yield* download(`${url.replace(/\/+$/, '')}/${file}`, path, timeoutSeconds);
    if (!expected.equals(yield* fs.readFile(path))) {
      return yield* new PublicAssetMismatch({ message: `Public ${file} differs from the prepared file.` });
    }
  }).pipe(Effect.retry({
    times: 5,
    schedule: Schedule.exponential('1 second'),
    while: (error) => error._tag === 'PublicAssetMismatch',
  }));
});

const verifySource = Effect.fn('Release.verifySource')(function*(track: ReleaseTrack, source: string, metadata: string) {
  const fs = yield* FileSystem.FileSystem;
  assert.equal(yield* capture(['git', 'rev-parse', 'HEAD']), source, 'Source commit changed during preparation.');
  assert.equal(yield* fs.readFileString(join(root, track.metadata)), metadata, 'Metadata changed during preparation.');
  assert.equal(yield* capture(['git', 'diff', '--name-only', 'HEAD', '--', '.', `:(exclude)${track.metadata}`]), '',
    'Tracked source changed during preparation.');
  assert.equal(yield* capture(['git', 'ls-files', '--others', '--exclude-standard']), '', 'Untracked source appeared during preparation.');
});

export const releaseOta = Effect.fn('Release.releaseOta')(function*(track: ReleaseTrack, options: {
  publish: boolean;
  dryRun: boolean;
  skipChecks: boolean;
  resume: string | undefined;
}) {
  assert.equal(track.updater, 'nsh', `Track ${track.id} does not support OTA.`);
  assert(!(options.publish && options.skipChecks), '--skip-checks cannot be used with --publish.');
  assert(!(options.resume && (options.dryRun || options.skipChecks)), '--resume cannot be combined with --dry-run or --skip-checks.');
  assert(!options.resume || options.publish, '--resume requires --publish.');
  assert.equal(yield* capture(['git', 'rev-parse', '--abbrev-ref', 'HEAD']), 'main', 'Release OTA from main.');
  const metadataFile = join(root, track.metadata);
  const fs = yield* FileSystem.FileSystem;
  const original = yield* fs.readFileString(metadataFile);
  const metadata = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))(original);
  const expected = yield* releaseMetadata(yield* parseVersion(metadata.version), track.tagPrefix);
  assert.equal(expected.channel, 'stable', 'OTA currently supports stable releases only.');
  assert.equal(metadata.id, track.applicationId);
  assert(metadata.updater.url === expected.updaterUrl
    || (interfaceBuildScheme(metadata.version, metadata.build) === 'legacy'
      && metadata.updater.url === `${artifactBaseUrl(expected.tag)}/latest.json`),
  'Stable releases must use the rolling stable feed URL.');
  assert.notEqual(interfaceRevisionForBuild(metadata.version, metadata.build), null, 'Invalid local build number.');
  const release = yield* currentRelease(track, expected.tag, Boolean(options.resume));
  const source = yield* capture(['git', 'rev-parse', 'HEAD']);
  const status = options.resume
    ? (yield* capture(['git', 'diff', '--name-only', 'HEAD', '--', '.', `:(exclude)${track.metadata}`]))
      + (yield* capture(['git', 'ls-files', '--others', '--exclude-standard']))
    : yield* capture(['git', 'status', '--porcelain', '--untracked-files=all']);
  if (status && !options.dryRun) return yield* new ReleaseError({ message: `Commit or stash source changes before releasing OTA:\n${status}` });

  yield* capture(['git', 'fetch', `https://github.com/${repo}.git`, `refs/tags/${expected.tag}`]);
  const baseCommit = yield* capture(['git', 'rev-parse', 'FETCH_HEAD^{commit}']);
  yield* capture(['git', 'merge-base', '--is-ancestor', baseCommit, 'HEAD']);
  const baseMetadata = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))(
    yield* capture(['git', 'show', `${baseCommit}:${track.metadata}`]),
  );
  assert.deepEqual({ ...metadata, build: baseMetadata.build }, baseMetadata,
    'OTA may change only the NSH build in metadata; capabilities, trust and version changes require an APK.');
  const nativeChanges = yield* capture(['git', 'diff', '--name-only', baseCommit, '--',
    ...nativeInputs]);
  assert(!nativeChanges, `These changes require an APK release:\n${nativeChanges}`);
  const decodeDependencies = Schema.decodeUnknownEffect(Schema.fromJsonString(packageDependencies));
  assert.deepEqual(yield* decodeDependencies(yield* fs.readFileString(join(root, 'package.json'))),
    yield* decodeDependencies(yield* capture(['git', 'show', `${baseCommit}:package.json`])),
    'Dependency changes require an APK release.');

  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: 'anki-ota-' });
  const lock = resolve(root, yield* capture(['git', 'rev-parse', '--git-common-dir']), `ota-${track.id}.lock`);
  let out: string | undefined;
  let createdOut = false;
  let prepared = false;
  let allocatedMetadata: string | undefined;
  const remoteLock = `tags/ota-lock-${track.id}`;
  let env: Environment = yield* releaseEnvironment(track, { ...expected, build: metadata.build });
  const prepareAndPublish = Effect.gen(function*() {
    if (!options.dryRun) {
      yield* Effect.acquireRelease(
        fs.makeDirectory(lock).pipe(Effect.mapError((error) => new ReleaseError({
          message: `Cannot acquire OTA lock ${lock}: ${error.message}`,
        }))),
        () => fs.remove(lock, { recursive: true }).pipe(Effect.orDie),
      );
      assert.equal(yield* fs.readFileString(metadataFile), original, 'Metadata changed while acquiring the OTA lock.');
    }
    const previous = join(scratch, 'previous');
    if (options.resume) {
      out = resolve(options.resume);
      assert.equal((yield* fs.readFileString(join(out, 'source.txt'))).trim(), source, 'Prepared OTA belongs to another source commit.');
      assert.equal((yield* fs.readFileString(join(out, 'checks.txt'))).trim(), 'passed', 'Prepared OTA did not pass release checks.');
      assert.equal(yield* fs.readFileString(join(out, 'metadata.json')), original, 'Local metadata differs from the prepared OTA.');
      yield* verifyPrepared(out, metadataFile, track, env);
      prepared = true;
    } else {
      const releaseBase = artifactBaseUrl(expected.tag);
      yield* downloadManifests(`${releaseBase}/latest.json`, previous);
      const current = yield* readOtaManifest(previous, { ...metadata, tag: expected.tag });
      const build = nextBuildForVersion(metadata.version, [
        metadata.build,
        current.package.build,
        ...assetBuilds(release, metadata.version),
      ]);
      assert(build !== null, 'No OTA build slots remain; publish a new APK release.');
      assert.notEqual(interfaceRevisionForBuild(metadata.version, build), null);
      out = join(root, 'dist', `ota-${expected.tag}-${build}`);
      const versionedApk = versionedApkName(track.apk, metadata.version);
      process.stdout.write(`${JSON.stringify({ track: track.id, tag: expected.tag, version: metadata.version,
        build, package: packageAssetName(build), apk: track.apk, versionedApk, out, release: release.url }, null, 2)}\n`);
      if (options.dryRun) return;
      assert(!(yield* fs.exists(out)), `Prepared directory already exists: ${out}. Resume it or move it aside.`);
      yield* verifySigningFiles(track);
      const next = original.replace(/("build"\s*:\s*)\d+/, (_match, before: string) => `${before}${build}`);
      allocatedMetadata = next;
      yield* Effect.uninterruptible(fs.writeFileString(metadataFile, next));
      const nextMetadata = yield* readMetadata(metadataFile);
      assert.equal(nextMetadata.build, build);
      env = yield* releaseEnvironment(track, { ...expected, build: nextMetadata.build });
      yield* fs.remove(join(root, track.unsignedApk), { force: true });
      if (options.skipChecks) yield* run(['bash', 'tools/gradle.sh', 'prepareShell'], env);
      else yield* run(track.checkCommand, env);
      yield* verifySource(track, source, next);
      yield* fs.makeDirectory(out, { recursive: true });
      createdOut = true;
      yield* fs.makeDirectory(join(out, 'previous'));
      for (const name of manifests) yield* fs.copyFile(join(previous, name), join(out, 'previous', name));
      yield* fs.writeFileString(join(out, 'metadata.json'), next);
      yield* fs.writeFileString(join(out, 'source.txt'), `${source}\n`);
      for (const command of track.buildCommands) yield* run(command, env);
      const apk = yield* signApk(track, { version: nextMetadata.version, versionCode: expected.versionCode }, env, out);
      const versionedPath = join(out, versionedApk);
      yield* fs.copyFile(apk, versionedPath);
      yield* fs.writeFileString(join(out, 'SHA256SUMS.txt'), yield* checksumText(apk, track.apk));
      const pkg = join(out, packageAssetName(build));
      yield* run([cli, 'publish', dirname(track.metadata), '--key', join(trust, 'release.secret'),
        '--cert', join(trust, 'release.cert'), '--min-runtime', '0.11.0', '--source-map', 'none', '-o', pkg], env);
      yield* run([cli, 'update-manifest', '--entry', dirname(track.metadata), '--key', join(trust, 'update.secret'),
        '--package', pkg, '--base-url', releaseBase, '-o', out, versionedPath], env);
      yield* verifyPrepared(out, metadataFile, track, env);
      yield* verifySource(track, source, next);
      yield* fs.writeFileString(join(out, 'checks.txt'), options.skipChecks ? 'skipped\n' : 'passed\n');
      prepared = true;
    }

    const resume = `bun run release -- ota --track ${track.id} --resume ${JSON.stringify(out)} --publish`;
    if (!options.publish) {
      process.stdout.write(options.skipChecks
        ? `Prepared OTA for local inspection only; checks were skipped. Files: ${out}\n`
        : `Prepared OTA. Publish with:\n${resume}\nCommit ${track.metadata} after publication.\n`);
      return;
    }
    if (!out) return yield* new ReleaseError({ message: 'OTA preparation directory is missing.' });
    const preparedDirectory = out;
    const candidate = yield* readOtaManifest(preparedDirectory, { ...(yield* readMetadata(metadataFile)), tag: expected.tag });
    yield* verifySource(track, source, yield* fs.readFileString(join(preparedDirectory, 'metadata.json')));
    process.stdout.write(`Acquiring publication lock refs/${remoteLock}. If it already exists, confirm the previous publisher has stopped before deleting it.\n`);
    yield* Effect.acquireRelease(
      capture(['gh', 'api', '--method', 'POST', `repos/${repo}/git/refs`,
        '-f', `ref=refs/${remoteLock}`, '-f', `sha=${baseCommit}`]),
      () => capture(['gh', 'api', '--method', 'DELETE', `repos/${repo}/git/refs/${remoteLock}`]).pipe(Effect.orDie),
    );
    const latest = yield* currentRelease(track, expected.tag, Boolean(options.resume));
    assert(assetBuilds(latest, metadata.version).every((build) => build <= candidate.package.build),
      'A higher OTA build was uploaded; prepare a new build.');
    const remote = join(scratch, 'remote');
    yield* fs.makeDirectory(remote);
    const releaseBase = artifactBaseUrl(expected.tag);
    for (const name of manifests) {
      if (options.resume && !latest.assets.some((asset) => asset.name === name)) continue;
      yield* download(`${releaseBase}/${name}`, join(remote, name));
      const bytes = Buffer.from(yield* fs.readFile(join(remote, name)));
      const matches = bytes.equals(yield* fs.readFile(join(preparedDirectory, name)))
        || bytes.equals(yield* fs.readFile(join(preparedDirectory, 'previous', name)));
      assert(matches,
        'The public feed changed since preparation. Prepare a new OTA instead of overwriting it.');
    }
    const name = packageAssetName(candidate.package.build);
    if (!latest.assets.some((asset) => asset.name === name)) {
      yield* run(['gh', 'release', 'upload', expected.tag, join(preparedDirectory, name), '--repo', repo]);
    }
    yield* download(candidate.package.url, join(remote, name));
    const uploaded = Buffer.from(yield* fs.readFile(join(remote, name)));
    assert(uploaded.equals(yield* fs.readFile(join(preparedDirectory, name))),
      'Public package differs from the prepared package; refusing to replace the manifest.');
    const versionedApk = versionedApkName(track.apk, metadata.version);
    const apkFiles = [versionedApk, track.apk, 'SHA256SUMS.txt'];
    const replaceChanged = Effect.fnUntraced(function*(files: string[]) {
      const changed: string[] = [];
      for (const file of files) {
        const asset = latest.assets.find((entry) => entry.name === file);
        if (options.resume && asset) {
          const expected = Buffer.from(yield* fs.readFile(join(preparedDirectory, file)));
          if (asset.digest === 'sha256:' + createHash('sha256').update(expected).digest('hex')) continue;
          const path = join(remote, file);
          if (!(yield* fs.exists(path))) yield* download(`${releaseBase}/${file}`, path, 300);
          if (expected.equals(yield* fs.readFile(path))) continue;
        }
        changed.push(file);
      }
      if (changed.length) {
        yield* run(['gh', 'release', 'upload', expected.tag, ...changed.map((file) => join(preparedDirectory, file)),
          '--clobber', '--repo', repo]);
      }
    });
    const downloadApkFiles = Effect.forEach(apkFiles,
      (file) => verifyDownload(releaseBase, remote, preparedDirectory, file, 300),
      { concurrency: 2, discard: true });
    yield* replaceChanged(apkFiles);
    yield* downloadApkFiles;
    yield* verifyPreparedApk(remote, metadataFile, track, env);
    yield* replaceChanged(manifests);
    for (const file of manifests) {
      yield* verifyDownload(releaseBase, remote, preparedDirectory, file, 60);
    }
    yield* download(candidate.package.url, join(remote, name));
    yield* downloadApkFiles;
    yield* verifyPrepared(remote, metadataFile, track, env);
    process.stdout.write(`Published and publicly verified OTA build ${candidate.package.build}: ${release.url}\n` +
      `Refreshed ${versionedApk}, ${track.apk}, SHA256SUMS.txt, ${packageAssetName(candidate.package.build)}, ` +
      `latest.json and latest.json.sig on the same tag. Commit ${track.metadata}, then check the new build on the phone.\n`);
  });
  const rollback = Effect.gen(function*() {
    if (!prepared && allocatedMetadata && (yield* fs.readFileString(metadataFile)) === allocatedMetadata) {
      yield* fs.writeFileString(metadataFile, original);
    }
    if (!prepared && createdOut && out) yield* fs.remove(out, { recursive: true, force: true });
    if (out && prepared) process.stderr.write(`Prepared files retained in ${out}. Retry with --resume ${JSON.stringify(out)} --publish.\n`);
  });
  yield* prepareAndPublish.pipe(Effect.onError(() => rollback.pipe(Effect.orDie)));
}, Effect.scoped);
