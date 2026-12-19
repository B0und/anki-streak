import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Option, Schema } from 'effect';
import { interfaceRevisionForBuild, nshMetadataSchema, parseVersion, releaseMetadata } from './release-meta';
import { parseTracksConfigText, trackById } from './release-tracks';
import { readOtaManifest } from './ota-manifest';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    track: { type: 'string' },
    metadata: { type: 'string' },
    'ota-only': { type: 'boolean', default: false },
  },
});
if (positionals.length > 1) {
  throw new Error('Usage: bun scripts/check-ota.ts [--track ID] [--metadata FILE] [--ota-only] [release-dir]');
}

const tracks = parseTracksConfigText(readFileSync(join(root, 'release-tracks.json'), 'utf8'));
const track = trackById(tracks, values.track ?? tracks.defaultTrack);
if (track.updater !== 'nsh') throw new Error(`Release track ${track.id} does not publish NSH updates.`);

const metadataFile = values.metadata
  ? resolve(process.cwd(), values.metadata)
  : join(root, track.metadata);
const decodedMetadata = Schema.decodeUnknownOption(
  Schema.fromJsonString(nshMetadataSchema),
)(readFileSync(metadataFile, 'utf8'));
if (Option.isNone(decodedMetadata)) throw new Error(`${metadataFile} must be a valid NSH metadata object.`);
const metadata = decodedMetadata.value;
const parsed = parseVersion(metadata.version);
const expected = releaseMetadata(parsed.version, track.tagPrefix);
assert.equal(metadata.id, track.applicationId, 'Release metadata id must match the track applicationId.');
assert.notEqual(
  interfaceRevisionForBuild(parsed.version, metadata.build),
  null,
  `Release metadata build ${metadata.build} is not in the ${parsed.version} slot range.`,
);
assert.equal(metadata.updater.url, expected.updaterUrl,
  `Release metadata updater URL must be ${expected.updaterUrl}.`);

const otaOnly = values['ota-only'];
const dir = resolve(positionals[0] ?? join(root, 'dist', expected.tag));
if (!otaOnly) {
  const apk = join(dir, track.apk);
  const embedded = execFileSync('unzip', ['-p', apk, 'assets/nsh/assets/nsh-updater.json'], { encoding: 'utf8' });
  const decodedEmbedded = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))(embedded);
  if (Option.isNone(decodedEmbedded)) throw new Error('Embedded NSH updater configuration must be valid JSON.');
  const embeddedJson = decodedEmbedded.value;
  const expectedEmbedded = Object.assign(
    { id: metadata.id, version: metadata.version, build: metadata.build },
    metadata.updater,
  );
  assert.deepEqual(embeddedJson, expectedEmbedded);
}
const update = readOtaManifest(dir, metadata);
const pkg = update.package;
assert.equal(pkg.build, metadata.build, 'The manifest package build must match the release metadata');
assert.equal(pkg.version, metadata.version);
const packageName = otaOnly ? `interface-${metadata.build}.nshpkg` : 'interface.nshpkg';
const packageUrl = new URL(packageName, expected.updaterUrl).href;
assert.equal(pkg.url, packageUrl, `The OTA manifest package URL must be ${packageUrl}.`);
const bytes = readFileSync(join(dir, packageName));
assert.equal(bytes.length, pkg.size);
assert.equal(createHash('sha256').update(bytes).digest('hex'), pkg.sha256);
console.log(
  `Verified ${track.id} ${otaOnly ? 'OTA' : 'embedded NSH'} package ${packageName}, signed manifest and digest for build ${pkg.build}`,
);
