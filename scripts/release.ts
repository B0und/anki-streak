import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resolveRelease, updatedMetadataText, type ReleaseMetadata } from './release-meta';
import { parseTracksConfigText, trackById, type ReleaseTrack } from './release-tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const tracksPath = join(root, 'release-tracks.json');
const nshCli = join(root, '.nsh-build', '0.9.0', 'nsh', 'bin', 'nsh');
const releaseRepo = 'B0und/anki-streak';

type Environment = NodeJS.ProcessEnv;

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

function releaseEnvironment(track: ReleaseTrack, metadata: ReleaseMetadata): Environment {
  const env: Environment = { ...process.env };
  const local = join(homedir(), '.local', 'share', 'anki-streak-build');
  if (!env.JAVA_HOME && existsSync(join(local, 'jdk', 'bin', 'java'))) {
    env.JAVA_HOME = join(local, 'jdk');
  }
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && existsSync(join(local, 'sdk'))) {
    env.ANDROID_HOME = join(local, 'sdk');
  }
  if (env.JAVA_HOME) {
    env.PATH = `${join(env.JAVA_HOME, 'bin')}:${env.PATH ?? ''}`;
  }
  env.RELEASE_TRACK = track.id;
  env.RELEASE_APPLICATION_ID = track.applicationId;
  env.RELEASE_TAG = metadata.tag;
  env.RELEASE_VERSION = metadata.version;
  env.RELEASE_VERSION_CODE = String(metadata.versionCode);
  env.RELEASE_BUILD = String(metadata.build);
  env.RELEASE_UPDATER_URL = metadata.updaterUrl;
  return env;
}

function buildTools(env: Environment): string {
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK.');
  const directory = join(sdk, 'build-tools');
  const versions = readdirSync(directory).filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort(Bun.semver.order);
  const newest = versions.at(-1);
  if (!newest) throw new Error(`No Android build-tools were found in ${directory}.`);
  return join(directory, newest);
}

function inspectApk(tools: string, apk: string) {
  const output = execFileSync(join(tools, 'aapt2'), ['dump', 'badging', apk], { encoding: 'utf8' });
  const line = output.split('\n', 1)[0] ?? '';
  const field = (name: string) => {
    const match = new RegExp(`(?:^| )${name}='([^']*)'`).exec(line);
    const value = match?.[1];
    if (value === undefined) throw new Error(`Could not read ${name} from the APK manifest.`);
    return value;
  };
  return {
    applicationId: field('name'),
    versionCode: Number(field('versionCode')),
    versionName: field('versionName'),
  };
}

function signAndPackage(track: ReleaseTrack, metadata: ReleaseMetadata, env: Environment): string {
  const signing = join(homedir(), '.config', 'anki-streak', 'signing');
  const trust = join(signing, 'nsh');
  const keys = [
    join(signing, track.keystore),
    join(signing, track.keystorePassword),
  ];
  if (track.updater === 'nsh') {
    keys.push(
      join(trust, 'release.secret'),
      join(trust, 'release.cert'),
      join(trust, 'root.pub'),
      join(trust, 'update.secret'),
    );
  }
  for (const key of keys) {
    if (!existsSync(key)) throw new Error(`Missing signing file: ${key}`);
  }
  const unsignedApk = join(root, track.unsignedApk);
  if (!existsSync(unsignedApk)) throw new Error(`Build the unsigned APK first: ${unsignedApk}`);
  if (track.updater === 'nsh' && !existsSync(nshCli)) {
    throw new Error(`Build the NSH tools first: ${nshCli}`);
  }

  const out = join(root, 'dist', metadata.tag);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const tools = buildTools(env);
  const apk = join(out, track.apk);
  run([
    join(tools, 'apksigner'), 'sign',
    '--ks', join(signing, track.keystore),
    '--ks-pass', `file:${join(signing, track.keystorePassword)}`,
    '--out', apk,
    unsignedApk,
  ], env);
  const certificates = execFileSync(join(tools, 'apksigner'), ['verify', '--print-certs', apk], {
    cwd: root, env, encoding: 'utf8',
  });
  const fingerprints = new Set(
    Array.from(certificates.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/gi), (match) => match[1]?.toLowerCase()),
  );
  if (fingerprints.size !== 1 || !fingerprints.has(track.certificateSha256)) {
    throw new Error(`APK certificate does not match the ${track.id} release key.`);
  }
  const actual = inspectApk(tools, apk);
  if (actual.applicationId !== track.applicationId) {
    throw new Error(`APK applicationId ${actual.applicationId} does not match track ${track.id}: ${track.applicationId}`);
  }
  if (actual.versionName !== metadata.version) {
    throw new Error(`APK versionName ${actual.versionName} does not match release ${metadata.version}`);
  }
  if (actual.versionCode !== metadata.versionCode) {
    throw new Error(`APK versionCode ${actual.versionCode} does not match expected ${metadata.versionCode}`);
  }
  if (track.apkSizeCheck) run(['bun', track.apkSizeCheck, apk], env);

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
    for (const file of ['latest.json', 'latest.json.sig', 'interface.nshpkg']) {
      if (!existsSync(join(out, file))) throw new Error(`NSH release did not create ${file}.`);
    }
    run(['bun', 'scripts/check-ota.ts', '--track', track.id, out], env);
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
    const { releaseOta } = await import('./release-ota');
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
      run(['bash', 'scripts/publish-release.sh', metadata.tag, releaseNotes], env);
      process.stdout.write(
        `Staged ${metadata.tag} for ${track.id}. Publication is pending.\n` +
        `Check progress with gh run list --workflow publish-release.yml --branch release-assets/${metadata.tag}\n` +
        'Verify the public release and downloads after the workflow succeeds.\n',
      );
    } else {
      process.stdout.write(`${JSON.stringify({ track: track.id, ...metadata }, null, 2)}\n`);
      process.stdout.write(
        `Prepared ${metadata.tag} for track ${track.id} in ${out}. Run scripts/publish-release.sh ${metadata.tag} <notes-file> to publish it.\n`,
      );
    }
  } finally {
    if (!stable || !tagged) writeFileSync(metadataPath, originalMetadata);
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
