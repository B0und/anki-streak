// @effect-diagnostics unstableApiUsage:off -- Pinned Bun platform services for release commands.
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { deploy, requireCurrentBackend } from './deploy';
import { releaseOta } from './ota';
import { capture, ReleaseError, run } from './command';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Cause, Effect, FileSystem, Schema } from 'effect';
import { checksumText, releaseEnvironment, signingDirectory, signApk, verifySigningFiles, type Environment } from './apk';
import { packageAssetName, verifyInterface, versionedApkName } from './manifest';
import { artifactBaseUrl, nshMetadataSchema, resolveRelease, updatedMetadataText, type ReleaseMetadata } from './metadata';
import { parseTracksConfigText, trackById, type ReleaseTrack } from './tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const tracksPath = join(root, 'release-tracks.json');
const nshCli = join(root, '.nsh-build', '0.11.0', 'nsh', 'bin', 'nsh');

const git = (args: string[], env?: Environment) => capture(['git', ...args], env);

const readReleaseNotes = Effect.fn('Release.readReleaseNotes')(function*(file: string | undefined) {
  const fs = yield* FileSystem.FileSystem;
  if (!file || !(yield* fs.exists(file))) {
    return yield* new ReleaseError({ message: 'Pass an existing release notes file with --notes when publishing.' });
  }
  return yield* fs.readFileString(file);
});

function usage() {
  process.stderr.write(`Usage: bun run release -- [--track ID] <target> [options]

Targets:
  status                  Show live versions and the two latest deployment snapshots
  auto | rollback         Plan a coordinated deployment or restore the previous snapshot
  patch | minor | major   Next stable version derived from the track's latest tag
  vX.Y.Z                  Explicit stable version
  beta                    Next beta for the next patch after the latest stable
  vX.Y.Z-beta.N           Explicit beta targeting the next patch after latest stable
  ota                     Next interface build on the current stable release

Options:
  --track <id>            Release track from release-tracks.json (default: defaultTrack)
  --notes <file>          Release notes (required with --publish)
  --publish               Stage APK publication in CI, or publish and verify OTA
  --skip-checks           Skip the track check command for a local build only
  --dry-run               Print the derived release metadata without changing files
  --resume <directory>    Publish an already prepared OTA (with --publish)
`);
}

const signAndPackage = Effect.fn('Release.signAndPackage')(function*(track: ReleaseTrack, metadata: ReleaseMetadata, env: Environment) {
  const fs = yield* FileSystem.FileSystem;
  const trust = join(signingDirectory(), 'nsh');
  yield* verifySigningFiles(track);
  if (track.updater === 'nsh' && !(yield* fs.exists(nshCli))) {
    return yield* new ReleaseError({ message: `Build the NSH tools first: ${nshCli}` });
  }

  const out = join(root, 'dist', metadata.tag);
  yield* fs.remove(out, { recursive: true, force: true });
  yield* fs.makeDirectory(out, { recursive: true });
  const apk = yield* signApk(track, metadata, env, out);
  yield* fs.writeFileString(join(out, 'SHA256SUMS.txt'), yield* checksumText(apk, track.apk));

  if (track.updater === 'nsh') {
    const versionedApk = join(out, versionedApkName(track.apk, metadata.version));
    yield* fs.copyFile(apk, versionedApk);
    const bundle = join(out, packageAssetName(metadata.build));
    yield* run([
      nshCli, 'publish', dirname(track.metadata),
      '--key', join(trust, 'release.secret'),
      '--cert', join(trust, 'release.cert'),
      '--min-runtime', '0.11.0',
      '--source-map', 'none',
      '-o', bundle,
    ], env);
    yield* run([nshCli, 'verify', bundle, '--root', join(trust, 'root.pub')], env);
    yield* run([
      nshCli, 'update-manifest',
      '--entry', dirname(track.metadata),
      '--key', join(trust, 'update.secret'),
      '--package', bundle,
      '--base-url', artifactBaseUrl(metadata.tag),
      '-o', out,
      versionedApk,
    ], env);
    const app = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))(yield* fs.readFileString(join(root, track.metadata)));
    yield* verifyInterface(out, { ...app, tag: metadata.tag }, track.apk);
  }
  return out;
});

const tagCommit = Effect.fn('Release.tagCommit')(function*(track: ReleaseTrack, metadata: ReleaseMetadata, temporary: boolean) {
  if (!temporary) {
    yield* git(['add', '--', track.metadata]);
    if (yield* git(['status', '--porcelain', '--', track.metadata])) {
      yield* git(['commit', '-m', `Release ${metadata.tag}`, '--', track.metadata]);
    }
    yield* git(['tag', metadata.tag]);
    return;
  }
  const blob = yield* git(['hash-object', '-w', track.metadata]);
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: 'anki-release-' });
  const env: Environment = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') };
  yield* git(['read-tree', 'HEAD'], env);
  yield* git(['update-index', '--add', '--cacheinfo', `100644,${blob},${track.metadata}`], env);
  const tree = yield* git(['write-tree'], env);
  const parent = yield* git(['rev-parse', 'HEAD']);
  const commit = yield* git(['commit-tree', tree, '-p', parent, '-m', `Release ${metadata.tag}`]);
  yield* git(['tag', metadata.tag, commit]);
}, Effect.scoped);

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    track: { type: 'string' },
    notes: { type: 'string', short: 'n' },
    publish: { type: 'boolean', default: false },
    'skip-checks': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    resume: { type: 'string' },
  },
});

const releaseApk = Effect.fn('Release.apk')(function*(
  track: ReleaseTrack, target: string, publish: boolean, dryRun: boolean, skipChecks: boolean, notes: string | undefined,
) {
  const fs = yield* FileSystem.FileSystem;
  if ((yield* git(['rev-parse', '--abbrev-ref', 'HEAD'])) !== 'main') {
    return yield* new ReleaseError({ message: 'Release from the main branch; beta releases are built from main without a separate branch.' });
  }
  const tags = (yield* git(['tag', '--list'])).split('\n').filter(Boolean);
  const metadata = yield* resolveRelease(track.tagPrefix, target, tags);
  if (dryRun) {
    process.stdout.write(`${JSON.stringify({ track: track.id, ...metadata }, null, 2)}\n`);
    return;
  }
  const releaseNotesText = publish ? yield* readReleaseNotes(notes) : '';
  const status = yield* git(['status', '--porcelain', '--untracked-files=all']);
  if (status) {
    return yield* new ReleaseError({ message: `Commit, stash, or remove uncommitted changes before releasing:\n${status}` });
  }

  const metadataPath = join(root, track.metadata);
  if (!(yield* fs.exists(metadataPath))) return yield* new ReleaseError({ message: `Missing release metadata file: ${metadataPath}` });
  const originalMetadata = yield* fs.readFileString(metadataPath);
  const updatedMetadata = yield* updatedMetadataText(
    originalMetadata,
    metadata,
    track.updater,
    track.applicationId,
  );
  const env = yield* releaseEnvironment(track, metadata);
  const stable = metadata.channel === 'stable';
  let tagged = false;
  yield* Effect.gen(function*() {
    yield* fs.writeFileString(metadataPath, updatedMetadata);
    if (!skipChecks) yield* run(track.checkCommand, env);
    for (const command of track.buildCommands) yield* run(command, env);
    const out = yield* signAndPackage(track, metadata, env);

    yield* tagCommit(track, metadata, !stable);
    tagged = true;

    if (publish) {
      const releaseNotes = join(out, 'notes.md');
      yield* fs.writeFileString(releaseNotes, releaseNotesText);
      yield* run(['bash', 'release/publish.sh', metadata.tag, releaseNotes], env);
      process.stdout.write(
        `Staged ${metadata.tag} for ${track.id}. Publication is pending.\n` +
        `Check progress with gh run list --workflow publish-release.yml --branch release-assets/${metadata.tag}\n` +
        'Verify the public release and downloads after the workflow succeeds.\n',
      );
    } else {
      process.stdout.write(`${JSON.stringify({ track: track.id, ...metadata }, null, 2)}\n`);
      process.stdout.write(
        `Prepared ${metadata.tag} for track ${track.id} in ${out}. Run release/publish.sh ${metadata.tag} <notes-file> to publish it.\n`,
      );
    }
  }).pipe(Effect.ensuring(Effect.suspend(() =>
    stable && tagged ? Effect.void : fs.writeFileString(metadataPath, originalMetadata).pipe(Effect.orDie),
  )));
});

const release = Effect.gen(function*() {
  const [target] = positionals;
  if (positionals.length !== 1 || !target) {
    usage();
    process.exit(1);
  }
  const publish = values.publish === true;
  const skipChecks = values['skip-checks'] === true;
  const dryRun = values['dry-run'] === true;
  const notes = values.notes ? resolve(process.cwd(), values.notes) : undefined;
  const fs = yield* FileSystem.FileSystem;
  const config = yield* parseTracksConfigText(yield* fs.readFileString(tracksPath));
  const track = yield* trackById(config, values.track ?? config.defaultTrack);
  if (target === 'status' || target === 'auto' || target === 'rollback') {
    if (skipChecks || notes || (publish && dryRun)) return yield* new ReleaseError({ message: 'Use --dry-run or --publish without --notes or --skip-checks.' });
    return yield* deploy(track, target, publish, values.resume, (file) => releaseApk(track, 'patch', true, false, false, file));
  }
  if (publish && dryRun) return yield* new ReleaseError({ message: 'Choose either --publish or --dry-run.' });
  if (publish) yield* requireCurrentBackend();
  if (target === 'ota') {
    if (notes) return yield* new ReleaseError({ message: 'OTA keeps the existing release notes; --notes is only for APK releases.' });
    yield* releaseOta(track, { publish, dryRun, skipChecks, resume: values.resume });
    return;
  }
  if (values.resume) return yield* new ReleaseError({ message: '--resume is only supported for OTA releases.' });
  if (publish && skipChecks) {
    return yield* new ReleaseError({ message: '--skip-checks cannot be used with --publish.' });
  }

  yield* releaseApk(track, target, publish, dryRun, skipChecks, notes);
});

BunRuntime.runMain(release.pipe(
  Effect.provide(BunServices.layer),
  Effect.tapCause((cause) => Effect.sync(() => {
    const error = Cause.squash(cause);
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  })),
), { disableErrorReporting: true });
