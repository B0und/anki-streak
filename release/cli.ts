import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Schema } from 'effect';
import { releaseEnvironment, signingDirectory, signApk, verifySigningFiles, type Environment } from './apk';
import { verifyInterface } from './manifest';
import { nshMetadataSchema, resolveRelease, updatedMetadataText, type ReleaseMetadata } from './metadata';
import { parseTracksConfigText, trackById, type ReleaseTrack } from './tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const tracksPath = join(root, 'release-tracks.json');
const nshCli = join(root, '.nsh-build', '0.9.0', 'nsh', 'bin', 'nsh');
const releaseRepo = 'B0und/anki-streak';

function git(args: string[], env: Environment = process.env): string {
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

function run(command: string[], env: Environment = process.env) {
  const result = Bun.spawnSync(command, { cwd: root, env, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} exited with status ${result.exitCode}`);
}

function readReleaseNotes(file: string | undefined): string {
  if (!file || !existsSync(file)) {
    throw new Error('Pass an existing release notes file with --notes when publishing.');
  }
  return readFileSync(file, 'utf8');
}

function usage() {
  process.stderr.write(`Usage: bun run release -- [--track ID] <target> [options]

Targets:
  patch | minor | major   Next stable version derived from the track's latest tag
  vX.Y.Z                  Explicit stable version
  beta                    Next beta for the track's latest stable version
  vX.Y.Z-beta.N           Explicit beta version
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

function signAndPackage(track: ReleaseTrack, metadata: ReleaseMetadata, env: Environment): string {
  const trust = join(signingDirectory(), 'nsh');
  verifySigningFiles(track);
  if (track.updater === 'nsh' && !existsSync(nshCli)) {
    throw new Error(`Build the NSH tools first: ${nshCli}`);
  }

  const out = join(root, 'dist', metadata.tag);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  signApk(track, metadata, env, out);

  if (track.updater === 'nsh') {
    const bundle = join(out, 'interface.nshpkg');
    run([
      nshCli, 'publish', dirname(track.metadata),
      '--key', join(trust, 'release.secret'),
      '--cert', join(trust, 'release.cert'),
      '--source-map', 'none',
      '-o', bundle,
    ], env);
    run([nshCli, 'verify', bundle, '--root', join(trust, 'root.pub')], env);
    run([
      nshCli, 'update-manifest',
      '--entry', dirname(track.metadata),
      '--key', join(trust, 'update.secret'),
      '--package', bundle,
      '--base-url', `https://github.com/${releaseRepo}/releases/download/${metadata.tag}`,
      '-o', out,
    ], env);
    const app = Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(readFileSync(join(root, track.metadata), 'utf8'));
    verifyInterface(out, app, track.apk);
  }
  return out;
}

function tagCommit(track: ReleaseTrack, metadata: ReleaseMetadata, temporary: boolean) {
  if (!temporary) {
    git(['add', '--', track.metadata]);
    if (git(['status', '--porcelain', '--', track.metadata])) {
      git(['commit', '-m', `Release ${metadata.tag}`, '--', track.metadata]);
    }
    git(['tag', metadata.tag]);
    return;
  }
  const blob = git(['hash-object', '-w', track.metadata]);
  const directory = mkdtempSync(join(tmpdir(), 'anki-release-'));
  try {
    const env: Environment = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') };
    git(['read-tree', 'HEAD'], env);
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},${track.metadata}`], env);
    const tree = git(['write-tree'], env);
    const parent = git(['rev-parse', 'HEAD']);
    const commit = git(['commit-tree', tree, '-p', parent, '-m', `Release ${metadata.tag}`]);
    git(['tag', metadata.tag, commit]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const config = parseTracksConfigText(readFileSync(tracksPath, 'utf8'));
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

try {
  const [target] = positionals;
  if (positionals.length !== 1 || !target) {
    usage();
    process.exit(1);
  }
  const publish = values.publish === true;
  const skipChecks = values['skip-checks'] === true;
  const dryRun = values['dry-run'] === true;
  const notes = values.notes ? resolve(process.cwd(), values.notes) : undefined;
  const track = trackById(config, values.track ?? config.defaultTrack);
  if (target === 'ota') {
    if (notes) throw new Error('OTA keeps the existing release notes; --notes is only for APK releases.');
    const { releaseOta } = await import('./ota');
    releaseOta(track, { publish, dryRun, skipChecks, resume: values.resume });
    process.exit(0);
  }
  if (values.resume) throw new Error('--resume is only supported for OTA releases.');
  if (publish && skipChecks) {
    throw new Error('--skip-checks cannot be used with --publish.');
  }

  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') {
    throw new Error('Release from the main branch; beta releases are built from main without a separate branch.');
  }
  const tags = git(['tag', '--list']).split('\n').filter(Boolean);
  const metadata = resolveRelease(track.tagPrefix, target, tags);
  if (dryRun) {
    process.stdout.write(`${JSON.stringify({ track: track.id, ...metadata }, null, 2)}\n`);
    process.exit(0);
  }
  const releaseNotesText = publish ? readReleaseNotes(notes) : '';
  const status = git(['status', '--porcelain', '--untracked-files=all']);
  if (status) {
    throw new Error(`Commit, stash, or remove uncommitted changes before releasing:\n${status}`);
  }

  const metadataPath = join(root, track.metadata);
  if (!existsSync(metadataPath)) throw new Error(`Missing release metadata file: ${metadataPath}`);
  const originalMetadata = readFileSync(metadataPath, 'utf8');
  const updatedMetadata = updatedMetadataText(
    originalMetadata,
    metadata,
    track.updater,
    track.applicationId,
  );
  const env = releaseEnvironment(track, metadata);
  const stable = metadata.channel === 'stable';
  let tagged = false;
  try {
    writeFileSync(metadataPath, updatedMetadata);
    if (!skipChecks) run(track.checkCommand, env);
    for (const command of track.buildCommands) run(command, env);
    const out = signAndPackage(track, metadata, env);

    tagCommit(track, metadata, !stable);
    tagged = true;

    if (publish) {
      const releaseNotes = join(out, 'notes.md');
      writeFileSync(releaseNotes, releaseNotesText);
      run(['bash', 'release/publish.sh', metadata.tag, releaseNotes], env);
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
  } finally {
    if (!stable || !tagged) writeFileSync(metadataPath, originalMetadata);
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
