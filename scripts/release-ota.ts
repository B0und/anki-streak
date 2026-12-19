import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Schema } from 'effect';
import { buildForVersion, interfaceRevisionForBuild, nshMetadataSchema, releaseMetadata, tagsForTrack } from './release-meta';
import { readOtaManifest } from './ota-manifest';
import type { ReleaseTrack } from './release-tracks';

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
  assets: Schema.Array(Schema.Struct({ name: Schema.String })),
});
const packageDependencies = Schema.Struct({
  dependencies: Schema.Record(Schema.String, Schema.String),
  devDependencies: Schema.Record(Schema.String, Schema.String),
});

function output(command: string[]) {
  const [file, ...args] = command;
  assert(file);
  return execFileSync(file, args, { cwd: root, encoding: 'utf8', timeout: 120_000 }).trim();
}

function run(command: string[]) {
  const result = Bun.spawnSync(command, { cwd: root, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} exited with status ${result.exitCode}`);
}

function download(url: string, file: string) {
  run(['curl', '--fail', '--location', '--retry', '3', '--connect-timeout', '15', '--max-time', '60',
    '--silent', '--show-error', url, '-o', file]);
}

function readMetadata(file: string) {
  return Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(readFileSync(file, 'utf8'));
}

function currentRelease(track: ReleaseTrack, tag: string, resuming = false) {
  const releases = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.Struct({ tagName: Schema.String }))))(
    output(['gh', 'release', 'list', '--repo', repo, '--exclude-drafts', '--exclude-pre-releases',
      '--limit', '1000', '--json', 'tagName']),
  );
  const tags = tagsForTrack(track.tagPrefix, releases.map((release) => release.tagName))
    .sort((a, b) => Bun.semver.order(a.slice(track.tagPrefix.length), b.slice(track.tagPrefix.length)));
  assert.equal(tags.at(-1), tag, `OTA must target the track's newest published stable release (${tags.at(-1)}).`);
  const release = Schema.decodeUnknownSync(Schema.fromJsonString(releaseSchema))(
    output(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease,url,assets']),
  );
  assert(!release.isDraft && !release.isPrerelease && release.tagName === tag, 'OTA requires a public stable release.');
  for (const name of [track.apk, 'interface.nshpkg', ...(resuming ? [] : manifests)]) {
    assert(release.assets.some((asset) => asset.name === name), `Release ${tag} is missing ${name}.`);
  }
  return release;
}

function assetBuilds(release: typeof releaseSchema.Type, version: string) {
  return release.assets.flatMap(({ name }) => {
    const match = /^interface-(\d+)\.nshpkg$/.exec(name);
    if (!match) return [];
    const build = Number(match[1]);
    assert.notEqual(interfaceRevisionForBuild(version, build), null, `Asset ${name} is outside this version's build range.`);
    return [build];
  });
}

function verifyPackage(dir: string, track: ReleaseTrack, metadataFile: string) {
  const metadata = readMetadata(metadataFile);
  const roots = Schema.decodeUnknownSync(Schema.Struct({ packages: Schema.Struct({ roots: Schema.Array(Schema.String) }) }))(
    metadata.updater,
  ).packages.roots;
  assert(roots.includes(readFileSync(join(trust, 'root.pub'), 'utf8').trim()), 'root.pub is not trusted by the released app.');
  run([cli, 'verify', join(dir, `interface-${metadata.build}.nshpkg`), '--root', join(trust, 'root.pub')]);
  run(['bun', 'scripts/check-ota.ts', '--track', track.id, '--metadata', metadataFile, '--ota-only', dir]);
}

function downloadManifests(url: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  for (const name of manifests) download(new URL(name, url).href, join(dir, name));
}

function verifySource(track: ReleaseTrack, source: string, metadata: string) {
  assert.equal(output(['git', 'rev-parse', 'HEAD']), source, 'Source commit changed during preparation.');
  assert.equal(readFileSync(join(root, track.metadata), 'utf8'), metadata, 'Metadata changed during preparation.');
  assert.equal(output(['git', 'diff', '--name-only', 'HEAD', '--', '.', `:(exclude)${track.metadata}`]), '',
    'Tracked source changed during preparation.');
  assert.equal(output(['git', 'ls-files', '--others', '--exclude-standard']), '', 'Untracked source appeared during preparation.');
}

export function releaseOta(track: ReleaseTrack, options: {
  publish: boolean;
  dryRun: boolean;
  skipChecks: boolean;
  resume: string | undefined;
}) {
  assert.equal(track.updater, 'nsh', `Track ${track.id} does not support OTA.`);
  assert(!(options.publish && options.skipChecks), '--skip-checks cannot be used with --publish.');
  assert(!(options.resume && (options.dryRun || options.skipChecks)), '--resume cannot be combined with --dry-run or --skip-checks.');
  assert(!options.resume || options.publish, '--resume requires --publish.');
  assert.equal(output(['git', 'rev-parse', '--abbrev-ref', 'HEAD']), 'main', 'Release OTA from main.');
  const metadataFile = join(root, track.metadata);
  const original = readFileSync(metadataFile, 'utf8');
  const metadata = readMetadata(metadataFile);
  const expected = releaseMetadata(metadata.version, track.tagPrefix);
  assert.equal(expected.channel, 'stable', 'OTA currently supports stable releases only.');
  assert.equal(metadata.id, track.applicationId);
  assert.equal(metadata.updater.url, expected.updaterUrl);
  assert.notEqual(interfaceRevisionForBuild(metadata.version, metadata.build), null, 'Invalid local build number.');
  const release = currentRelease(track, expected.tag, Boolean(options.resume));
  const source = output(['git', 'rev-parse', 'HEAD']);
  const status = options.resume
    ? output(['git', 'diff', '--name-only', 'HEAD', '--', '.', `:(exclude)${track.metadata}`])
      + output(['git', 'ls-files', '--others', '--exclude-standard'])
    : output(['git', 'status', '--porcelain', '--untracked-files=all']);
  if (status && !options.dryRun) throw new Error(`Commit or stash source changes before releasing OTA:\n${status}`);

  output(['git', 'fetch', `https://github.com/${repo}.git`, `refs/tags/${expected.tag}`]);
  const baseCommit = output(['git', 'rev-parse', 'FETCH_HEAD^{commit}']);
  output(['git', 'merge-base', '--is-ancestor', baseCommit, 'HEAD']);
  const baseMetadata = Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(
    output(['git', 'show', `${baseCommit}:${track.metadata}`]),
  );
  assert.deepEqual({ ...metadata, build: baseMetadata.build }, baseMetadata,
    'OTA may change only the NSH build in metadata; capabilities, trust and version changes require an APK.');
  const nativeChanges = output(['git', 'diff', '--name-only', baseCommit, '--',
    'host', 'modules', 'assets', 'bun.lock', 'scripts/build-nsh.ts', 'scripts/install-nsh.ts', 'scripts/prepare-shell.ts']);
  assert(!nativeChanges, `These changes require an APK release:\n${nativeChanges}`);
  const decodeDependencies = Schema.decodeUnknownSync(Schema.fromJsonString(packageDependencies));
  assert.deepEqual(decodeDependencies(readFileSync(join(root, 'package.json'), 'utf8')),
    decodeDependencies(output(['git', 'show', `${baseCommit}:package.json`])),
    'Dependency changes require an APK release.');

  const scratch = mkdtempSync(join(tmpdir(), 'anki-ota-'));
  const lock = resolve(root, output(['git', 'rev-parse', '--git-common-dir']), `ota-${track.id}.lock`);
  let locked = false;
  let out: string | undefined;
  let prepared = false;
  let allocatedMetadata: string | undefined;
  const remoteLock = `tags/ota-lock-${track.id}`;
  let remoteLocked = false;
  try {
    if (!options.dryRun) {
      try {
        mkdirSync(lock);
      } catch {
        throw new Error(`Another OTA command holds ${lock}. Remove it only if that command has stopped.`);
      }
      locked = true;
      assert.equal(readFileSync(metadataFile, 'utf8'), original, 'Metadata changed while acquiring the OTA lock.');
    }
    const previous = join(scratch, 'previous');
    if (options.resume) {
      out = resolve(options.resume);
      assert.equal(readFileSync(join(out, 'source.txt'), 'utf8').trim(), source, 'Prepared OTA belongs to another source commit.');
      assert.equal(readFileSync(join(out, 'checks.txt'), 'utf8').trim(), 'passed', 'Prepared OTA did not pass release checks.');
      assert.equal(readFileSync(join(out, 'metadata.json'), 'utf8'), original, 'Local metadata differs from the prepared OTA.');
      verifyPackage(out, track, metadataFile);
      prepared = true;
    } else {
      downloadManifests(metadata.updater.url, previous);
      const current = readOtaManifest(previous, metadata);
      const build = Math.max(metadata.build, current.package.build, ...assetBuilds(release, metadata.version)) + 1;
      const revision = interfaceRevisionForBuild(metadata.version, build);
      assert(revision !== null, 'No OTA build slots remain; publish a new APK release.');
      assert.equal(buildForVersion(metadata.version, revision), build);
      out = join(root, 'dist', `ota-${expected.tag}-${build}`);
      process.stdout.write(`${JSON.stringify({ track: track.id, tag: expected.tag, version: metadata.version,
        build, package: `interface-${build}.nshpkg`, out, release: release.url }, null, 2)}\n`);
      if (options.dryRun) return;
      assert(!existsSync(out), `Prepared directory already exists: ${out}. Resume it or move it aside.`);
      for (const name of ['release.secret', 'release.cert', 'root.pub', 'update.secret']) {
        assert(existsSync(join(trust, name)), `Missing signing file: ${join(trust, name)}`);
      }
      const next = original.replace(/("build"\s*:\s*)\d+/, (_match, before: string) => `${before}${build}`);
      allocatedMetadata = next;
      writeFileSync(metadataFile, next);
      assert.equal(readMetadata(metadataFile).build, build);
      if (options.skipChecks) run(['bash', 'scripts/gradle.sh', 'prepareShell']);
      else run(track.checkCommand);
      verifySource(track, source, next);
      mkdirSync(out, { recursive: true });
      mkdirSync(join(out, 'previous'));
      for (const name of manifests) writeFileSync(join(out, 'previous', name), readFileSync(join(previous, name)));
      writeFileSync(join(out, 'metadata.json'), next);
      writeFileSync(join(out, 'source.txt'), `${source}\n`);
      const pkg = join(out, `interface-${build}.nshpkg`);
      run([cli, 'publish', dirname(track.metadata), '--key', join(trust, 'release.secret'),
        '--cert', join(trust, 'release.cert'), '--source-map', 'none', '-o', pkg]);
      run([cli, 'update-manifest', '--entry', dirname(track.metadata), '--key', join(trust, 'update.secret'),
        '--package', pkg, '--base-url', dirname(metadata.updater.url), '-o', out]);
      verifyPackage(out, track, metadataFile);
      verifySource(track, source, next);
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
    const candidate = readOtaManifest(out, readMetadata(metadataFile));
    verifySource(track, source, readFileSync(join(out, 'metadata.json'), 'utf8'));
    process.stdout.write(`Acquiring publication lock refs/${remoteLock}. If it already exists, confirm the previous publisher has stopped before deleting it.\n`);
    output(['gh', 'api', '--method', 'POST', `repos/${repo}/git/refs`,
      '-f', `ref=refs/${remoteLock}`, '-f', `sha=${baseCommit}`]);
    remoteLocked = true;
    const latest = currentRelease(track, expected.tag, Boolean(options.resume));
    assert(assetBuilds(latest, metadata.version).every((build) => build <= candidate.package.build),
      'A higher OTA build was uploaded; prepare a new build.');
    const remote = join(scratch, 'remote');
    mkdirSync(remote);
    for (const name of manifests) {
      if (options.resume && !latest.assets.some((asset) => asset.name === name)) continue;
      download(new URL(name, metadata.updater.url).href, join(remote, name));
      const bytes = readFileSync(join(remote, name));
      assert([out, join(out, 'previous')].some((dir) => bytes.equals(readFileSync(join(dir, name)))),
        'The public feed changed since preparation. Prepare a new OTA instead of overwriting it.');
    }
    const name = `interface-${candidate.package.build}.nshpkg`;
    if (!latest.assets.some((asset) => asset.name === name)) {
      run(['gh', 'release', 'upload', expected.tag, join(out, name), '--repo', repo]);
    }
    download(candidate.package.url, join(remote, name));
    assert(readFileSync(join(remote, name)).equals(readFileSync(join(out, name))),
      'Public package differs from the prepared package; refusing to replace the manifest.');
    const preparedDirectory = out;
    const manifestFiles = manifests.map((file) => join(preparedDirectory, file));
    run(['gh', 'release', 'upload', expected.tag, ...manifestFiles, '--clobber', '--repo', repo]);
    downloadManifests(metadata.updater.url, remote);
    for (const file of manifests) {
      assert(readFileSync(join(remote, file)).equals(readFileSync(join(out, file))), `Public ${file} differs from the prepared file.`);
    }
    download(candidate.package.url, join(remote, name));
    verifyPackage(remote, track, metadataFile);
    process.stdout.write(`Published and publicly verified OTA build ${candidate.package.build}: ${release.url}\nCommit ${track.metadata}, then check the new build on the phone.\n`);
  } catch (error) {
    if (!prepared && allocatedMetadata && readFileSync(metadataFile, 'utf8') === allocatedMetadata) {
      writeFileSync(metadataFile, original);
    }
    if (out && prepared) process.stderr.write(`Prepared files retained in ${out}. Retry with --resume ${JSON.stringify(out)} --publish.\n`);
    throw error;
  } finally {
    try {
      if (remoteLocked) {
        output(['gh', 'api', '--method', 'DELETE', `repos/${repo}/git/refs/${remoteLock}`]);
      }
    } finally {
      if (locked) rmSync(lock, { recursive: true });
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}
