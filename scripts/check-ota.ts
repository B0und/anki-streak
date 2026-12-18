import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Option, Schema } from 'effect';
import { interfaceRevisionForBuild, nshMetadataSchema, parseVersion, releaseMetadata } from './release-meta';
import { parseTracksConfigText, trackById } from './release-tracks';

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

const latestManifestSchema = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String,
    package: Schema.Struct({
      version: Schema.String,
      build: Schema.Number,
      url: Schema.String,
      sha256: Schema.String,
      size: Schema.Number,
    }),
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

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

const dir = resolve(positionals[0] ?? join(root, 'dist', expected.tag));
if (!values['ota-only']) {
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
const manifest = readFileSync(join(dir, 'latest.json'));
const signature = Buffer.from(readFileSync(join(dir, 'latest.json.sig'), 'utf8').trim(), 'base64');
const key = createPublicKey({
  key: Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    Buffer.from(metadata.updater.publicKey, 'base64'),
  ]),
  format: 'der', type: 'spki',
});
assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), manifest]), key, signature));
const decodedUpdate = Schema.decodeUnknownOption(
  Schema.fromJsonString(latestManifestSchema),
)(manifest.toString('utf8'));
if (Option.isNone(decodedUpdate)) throw new Error('latest.json must be a valid NSH update manifest.');
const update = decodedUpdate.value;
assert.equal(update.id, metadata.id);
const pkg = update.package;
assert.equal(pkg.build, metadata.build, 'The launch manifest must match the APK to prevent a redundant OTA');
assert.equal(pkg.version, metadata.version);
assert.equal(pkg.url, new URL('interface.nshpkg', expected.updaterUrl).href);
const bytes = readFileSync(join(dir, 'interface.nshpkg'));
assert.equal(bytes.length, pkg.size);
assert.equal(createHash('sha256').update(bytes).digest('hex'), pkg.sha256);
console.log(
  `Verified ${track.id} embedded NSH configuration, signed manifest and OTA package digest for build ${pkg.build}`,
);
