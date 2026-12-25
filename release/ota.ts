// @effect-diagnostics unstableApiUsage:off -- Pinned Effect filesystem for scoped OTA staging.
import { capture, ReleaseError, run, download } from './command';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { buildForVersion, interfaceRevisionForBuild, nshMetadataSchema, releaseMetadata, tagsForTrack, versionCodeFor } from './metadata';
import { readOtaManifest, verifyApkUpdaterConfig, verifyInterface } from './manifest';
import type { ReleaseTrack } from './tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = 'B0und/anki-streak';
const cli = join(root, '.nsh-build/0.9.0/nsh/bin/nsh');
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

function readMetadata(file: string) {
  return Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(readFileSync(file, 'utf8'));
}

const currentRelease = Effect.fn('Release.currentRelease')(function*(track: ReleaseTrack, tag: string, resuming = false) {
  const releases = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.Struct({ tagName: Schema.String }))))(
    yield* capture(['gh', 'release', 'list', '--repo', repo, '--exclude-drafts', '--exclude-pre-releases',
      '--limit', '1000', '--json', 'tagName']),
  );
  const tags = tagsForTrack(track.tagPrefix, releases.map((release) => release.tagName))
    .sort((a, b) => Bun.semver.order(a.slice(track.tagPrefix.length), b.slice(track.tagPrefix.length)));
  assert.equal(tags.at(-1), tag, `OTA must target the track's newest published stable release (${tags.at(-1)}).`);
  const release = Schema.decodeUnknownSync(Schema.fromJsonString(releaseSchema))(
    yield* capture(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease,url,assets']),
  );
  assert(!release.isDraft && !release.isPrerelease && release.tagName === tag, 'OTA requires a public stable release.');
  for (const name of ['interface.nshpkg', ...(resuming ? [] : [track.apk, 'SHA256SUMS.txt', ...manifests])]) {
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

const verifyPackage = Effect.fn('Release.verifyPackage')(function*(dir: string, metadataFile: string) {
  const metadata = readMetadata(metadataFile);
  const roots = Schema.decodeUnknownSync(Schema.Struct({ packages: Schema.Struct({ roots: Schema.Array(Schema.String) }) }))(
    metadata.updater,
  ).packages.roots;
  assert(roots.includes(readFileSync(join(trust, 'root.pub'), 'utf8').trim()), 'root.pub is not trusted by the released app.');
  yield* run([cli, 'verify', join(dir, `interface-${metadata.build}.nshpkg`), '--root', join(trust, 'root.pub')]);
  yield* verifyInterface(dir, metadata);
});

const verifyPreparedApk = Effect.fn('Release.verifyPreparedApk')(function*(dir: string, metadataFile: string, track: ReleaseTrack, env: Environment) {
  const metadata = readMetadata(metadataFile);
  const apk = join(dir, track.apk);
  assert(existsSync(apk), `Prepared OTA is missing ${track.apk}.`);
  yield* verifyApk(track, { version: metadata.version, versionCode: versionCodeFor(metadata.version) }, env, apk);
  yield* verifyApkUpdaterConfig(apk, metadata);
  const checksumFile = join(dir, 'SHA256SUMS.txt');
  assert(existsSync(checksumFile), 'Prepared OTA is missing SHA256SUMS.txt.');
  assert.equal(readFileSync(checksumFile, 'utf8'), checksumText(apk, track.apk),
    'Prepared SHA256SUMS.txt does not match the signed APK.');
});

const verifyPrepared = Effect.fn('Release.verifyPrepared')(function*(dir: string, metadataFile: string, track: ReleaseTrack, env: Environment) {
  yield* verifyPackage(dir, metadataFile);
  yield* verifyPreparedApk(dir, metadataFile, track, env);
});

const downloadManifests = Effect.fn('Release.downloadManifests')(function*(url: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  for (const name of manifests) yield* download(new URL(name, url).href, join(dir, name));
});

class PublicAssetMismatch extends Schema.TaggedError<PublicAssetMismatch>()('PublicAssetMismatch', {
  message: Schema.String,
}) {}

const verifyDownload = Effect.fn('Release.verifyDownload')(function*(
  url: string, remote: string, prepared: string, file: string, timeoutSeconds: number,
) {
  const expected = readFileSync(join(prepared, file));
  const path = join(remote, file);
  yield* Effect.gen(function*() {
    yield* download(new URL(file, url).href, path, timeoutSeconds);
    if (!readFileSync(path).equals(expected)) {
      return yield* new PublicAssetMismatch({ message: `Public ${file} differs from the prepared file.` });
    }
  }).pipe(Effect.retry({
    times: 5,
    schedule: Schedule.exponential('1 second'),
    while: (error) => error._tag === 'PublicAssetMismatch',
  }));
});

const verifySource = Effect.fn('Release.verifySource')(function*(track: ReleaseTrack, source: string, metadata: string) {
  assert.equal(yield* capture(['git', 'rev-parse', 'HEAD']), source, 'Source commit changed during preparation.');
  assert.equal(readFileSync(join(root, track.metadata), 'utf8'), metadata, 'Metadata changed during preparation.');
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
  const original = readFileSync(metadataFile, 'utf8');
  const metadata = readMetadata(metadataFile);
  const expected = releaseMetadata(metadata.version, track.tagPrefix);
  assert.equal(expected.channel, 'stable', 'OTA currently supports stable releases only.');
  assert.equal(metadata.id, track.applicationId);
  assert.equal(metadata.updater.url, expected.updaterUrl);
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
  const baseMetadata = Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(
    yield* capture(['git', 'show', `${baseCommit}:${track.metadata}`]),
  );
  assert.deepEqual({ ...metadata, build: baseMetadata.build }, baseMetadata,
    'OTA may change only the NSH build in metadata; capabilities, trust and version changes require an APK.');
  const nativeChanges = yield* capture(['git', 'diff', '--name-only', baseCommit, '--',
    'host', 'modules', 'assets', 'bun.lock', 'tools/nsh']);
  assert(!nativeChanges, `These changes require an APK release:\n${nativeChanges}`);
  const decodeDependencies = Schema.decodeUnknownSync(Schema.fromJsonString(packageDependencies));
  assert.deepEqual(decodeDependencies(readFileSync(join(root, 'package.json'), 'utf8')),
    decodeDependencies(yield* capture(['git', 'show', `${baseCommit}:package.json`])),
    'Dependency changes require an APK release.');

  const fs = yield* FileSystem.FileSystem;
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: 'anki-ota-' });
  const lock = resolve(root, yield* capture(['git', 'rev-parse', '--git-common-dir']), `ota-${track.id}.lock`);
  let locked = false;
  let out: string | undefined;
  let createdOut = false;
  let prepared = false;
  let allocatedMetadata: string | undefined;
  const remoteLock = `tags/ota-lock-${track.id}`;
  let remoteLocked = false;
  let env: Environment = releaseEnvironment(track, { ...expected, build: metadata.build });
  const prepareAndPublish = Effect.gen(function*() {
    if (!options.dryRun) {
      yield* Effect.try({
        try: () => mkdirSync(lock),
        catch: () => new ReleaseError({ message: `Another OTA command holds ${lock}. Remove it only if that command has stopped.` }),
      });
      locked = true;
      assert.equal(readFileSync(metadataFile, 'utf8'), original, 'Metadata changed while acquiring the OTA lock.');
    }
    const previous = join(scratch, 'previous');
    if (options.resume) {
      out = resolve(options.resume);
      assert.equal(readFileSync(join(out, 'source.txt'), 'utf8').trim(), source, 'Prepared OTA belongs to another source commit.');
      assert.equal(readFileSync(join(out, 'checks.txt'), 'utf8').trim(), 'passed', 'Prepared OTA did not pass release checks.');
      assert.equal(readFileSync(join(out, 'metadata.json'), 'utf8'), original, 'Local metadata differs from the prepared OTA.');
      yield* verifyPrepared(out, metadataFile, track, env);
      prepared = true;
    } else {
      yield* downloadManifests(metadata.updater.url, previous);
      const current = readOtaManifest(previous, metadata);
      const build = Math.max(metadata.build, current.package.build, ...assetBuilds(release, metadata.version)) + 1;
      const revision = interfaceRevisionForBuild(metadata.version, build);
      assert(revision !== null, 'No OTA build slots remain; publish a new APK release.');
      assert.equal(buildForVersion(metadata.version, revision), build);
      out = join(root, 'dist', `ota-${expected.tag}-${build}`);
      process.stdout.write(`${JSON.stringify({ track: track.id, tag: expected.tag, version: metadata.version,
        build, package: `interface-${build}.nshpkg`, apk: track.apk, out, release: release.url }, null, 2)}\n`);
      if (options.dryRun) return;
      assert(!existsSync(out), `Prepared directory already exists: ${out}. Resume it or move it aside.`);
      verifySigningFiles(track);
      const next = original.replace(/("build"\s*:\s*)\d+/, (_match, before: string) => `${before}${build}`);
      allocatedMetadata = next;
      writeFileSync(metadataFile, next);
      const nextMetadata = readMetadata(metadataFile);
      assert.equal(nextMetadata.build, build);
      env = releaseEnvironment(track, { ...expected, build: nextMetadata.build });
      rmSync(join(root, track.unsignedApk), { force: true });
      if (options.skipChecks) yield* run(['bash', 'tools/gradle.sh', 'prepareShell'], env);
      else yield* run(track.checkCommand, env);
      yield* verifySource(track, source, next);
      mkdirSync(out, { recursive: true });
      createdOut = true;
      mkdirSync(join(out, 'previous'));
      for (const name of manifests) writeFileSync(join(out, 'previous', name), readFileSync(join(previous, name)));
      writeFileSync(join(out, 'metadata.json'), next);
      writeFileSync(join(out, 'source.txt'), `${source}\n`);
      for (const command of track.buildCommands) yield* run(command, env);
      yield* signApk(track, { version: nextMetadata.version, versionCode: expected.versionCode }, env, out);
      writeFileSync(join(out, 'SHA256SUMS.txt'), checksumText(join(out, track.apk), track.apk));
      const pkg = join(out, `interface-${build}.nshpkg`);
      yield* run([cli, 'publish', dirname(track.metadata), '--key', join(trust, 'release.secret'),
        '--cert', join(trust, 'release.cert'), '--source-map', 'none', '-o', pkg], env);
      yield* run([cli, 'update-manifest', '--entry', dirname(track.metadata), '--key', join(trust, 'update.secret'),
        '--package', pkg, '--base-url', dirname(metadata.updater.url), '-o', out], env);
      yield* verifyPrepared(out, metadataFile, track, env);
      yield* verifySource(track, source, next);
      writeFileSync(join(out, 'checks.txt'), options.skipChecks ? 'skipped\n' : 'passed\n');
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
    const candidate = readOtaManifest(preparedDirectory, readMetadata(metadataFile));
    yield* verifySource(track, source, readFileSync(join(preparedDirectory, 'metadata.json'), 'utf8'));
    process.stdout.write(`Acquiring publication lock refs/${remoteLock}. If it already exists, confirm the previous publisher has stopped before deleting it.\n`);
    yield* Effect.uninterruptible(Effect.gen(function*() {
      yield* capture(['gh', 'api', '--method', 'POST', `repos/${repo}/git/refs`,
        '-f', `ref=refs/${remoteLock}`, '-f', `sha=${baseCommit}`]);
      remoteLocked = true;
    }));
    const latest = yield* currentRelease(track, expected.tag, Boolean(options.resume));
    assert(assetBuilds(latest, metadata.version).every((build) => build <= candidate.package.build),
      'A higher OTA build was uploaded; prepare a new build.');
    const remote = join(scratch, 'remote');
    mkdirSync(remote);
    for (const name of manifests) {
      if (options.resume && !latest.assets.some((asset) => asset.name === name)) continue;
      yield* download(new URL(name, metadata.updater.url).href, join(remote, name));
      const bytes = readFileSync(join(remote, name));
      assert([preparedDirectory, join(preparedDirectory, 'previous')].some((dir) => bytes.equals(readFileSync(join(dir, name)))),
        'The public feed changed since preparation. Prepare a new OTA instead of overwriting it.');
    }
    const name = `interface-${candidate.package.build}.nshpkg`;
    if (!latest.assets.some((asset) => asset.name === name)) {
      yield* run(['gh', 'release', 'upload', expected.tag, join(preparedDirectory, name), '--repo', repo]);
    }
    yield* download(candidate.package.url, join(remote, name));
    assert(readFileSync(join(remote, name)).equals(readFileSync(join(preparedDirectory, name))),
      'Public package differs from the prepared package; refusing to replace the manifest.');
    const apkFiles = [track.apk, 'SHA256SUMS.txt'];
    const replaceChanged = Effect.fnUntraced(function*(files: string[]) {
      const changed: string[] = [];
      for (const file of files) {
        const asset = latest.assets.find((entry) => entry.name === file);
        if (options.resume && asset) {
          const expected = readFileSync(join(preparedDirectory, file));
          if (asset.digest === 'sha256:' + createHash('sha256').update(expected).digest('hex')) continue;
          const path = join(remote, file);
          if (!existsSync(path)) yield* download(new URL(file, metadata.updater.url).href, path, 300);
          if (readFileSync(path).equals(expected)) continue;
        }
        changed.push(file);
      }
      if (changed.length) {
        yield* run(['gh', 'release', 'upload', expected.tag, ...changed.map((file) => join(preparedDirectory, file)),
          '--clobber', '--repo', repo]);
      }
    });
    const downloadApkFiles = Effect.fnUntraced(function*() {
      for (const file of apkFiles) {
        yield* verifyDownload(metadata.updater.url, remote, preparedDirectory, file, 300);
      }
    });
    yield* replaceChanged(apkFiles);
    yield* downloadApkFiles();
    yield* verifyPreparedApk(remote, metadataFile, track, env);
    yield* replaceChanged(manifests);
    for (const file of manifests) {
      yield* verifyDownload(metadata.updater.url, remote, preparedDirectory, file, 60);
    }
    yield* download(candidate.package.url, join(remote, name));
    yield* downloadApkFiles();
    yield* verifyPrepared(remote, metadataFile, track, env);
    process.stdout.write(`Published and publicly verified OTA build ${candidate.package.build}: ${release.url}\n` +
      `Refreshed ${track.apk} and SHA256SUMS.txt on the same tag. Commit ${track.metadata}, then check the new build on the phone.\n`);
  });
  const rollback = Effect.sync(() => {
    if (!prepared && allocatedMetadata && readFileSync(metadataFile, 'utf8') === allocatedMetadata) {
      writeFileSync(metadataFile, original);
    }
    if (!prepared && createdOut && out) rmSync(out, { recursive: true, force: true });
    if (out && prepared) process.stderr.write(`Prepared files retained in ${out}. Retry with --resume ${JSON.stringify(out)} --publish.\n`);
  });
  const unlock = Effect.gen(function*() {
    if (remoteLocked) {
      yield* capture(['gh', 'api', '--method', 'DELETE', `repos/${repo}/git/refs/${remoteLock}`]);
    }
  }).pipe(Effect.orDie, Effect.ensuring(Effect.sync(() => {
    if (locked) rmSync(lock, { recursive: true });
  })));
  yield* prepareAndPublish.pipe(Effect.onError(() => rollback), Effect.ensuring(unlock));
}, Effect.scoped);
