import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Option, Schema } from 'effect';
import {
  basicMetadataSchema,
  interfaceRevisionForBuild,
  nshMetadataSchema,
  parseVersion,
  validateReleaseTag,
  releaseMetadata,
  type ReleaseMetadata,
} from './release-meta';
import {
  parseTracksConfigText,
  resolveTrackForTag,
  type ReleaseTrack,
} from './release-tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = parseTracksConfigText(readFileSync(join(root, 'release-tracks.json'), 'utf8'));

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    tag: { type: 'string' },
    metadata: { type: 'string' },
    'existing-tags': { type: 'string' },
  },
});
if (values.metadata && !values.tag) throw new Error('--metadata requires --tag.');

interface ValidatedTrack {
  metadata: ReleaseMetadata;
  build: number;
}

function validateTrack(
  track: ReleaseTrack,
  expectedTag?: string,
  metadataFile?: string,
): ValidatedTrack {
  const file = metadataFile ?? join(root, track.metadata);
  const text = readFileSync(file, 'utf8');
  if (track.updater === 'nsh') {
    const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(nshMetadataSchema))(text);
    if (Option.isNone(decoded)) throw new Error(`${file} must be a valid NSH metadata object.`);
    const source = decoded.value;
    const parsed = parseVersion(source.version);
    const expected = releaseMetadata(parsed.version, track.tagPrefix);
    if (expectedTag) {
      assert.equal(expected.tag, expectedTag, `${file} belongs to ${expected.tag}, not ${expectedTag}.`);
    }
    assert.equal(source.id, track.applicationId,
      `${file} id must match track applicationId ${track.applicationId}.`);
    const installedBuild = source.build;
    const revision = interfaceRevisionForBuild(parsed.version, installedBuild);
    assert.notEqual(revision, null, `${file} build ${installedBuild} is not in the ${parsed.version} slot range.`);
    if (expectedTag) {
      assert.equal(installedBuild, expected.build, `${file} build must be ${expected.build} for ${expectedTag}.`);
    }
    assert.equal(source.updater.url, expected.updaterUrl,
      `${file} updater URL must be ${expected.updaterUrl}.`);
    return { metadata: expected, build: installedBuild };
  }
  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(basicMetadataSchema))(text);
  if (Option.isNone(decoded)) throw new Error(`${file} must be a JSON object with a version.`);
  const source = decoded.value;
  const parsed = parseVersion(source.version);
  const expected = releaseMetadata(parsed.version, track.tagPrefix);
  if (expectedTag) {
    assert.equal(expected.tag, expectedTag, `${file} belongs to ${expected.tag}, not ${expectedTag}.`);
  }
  if (source.build === undefined) return { metadata: expected, build: expected.build };
  const installedBuild = source.build;
  const revision = interfaceRevisionForBuild(parsed.version, installedBuild);
  assert.notEqual(revision, null, `${file} build ${installedBuild} is not in the ${parsed.version} slot range.`);
  if (expectedTag) {
    assert.equal(installedBuild, expected.build, `${file} build must be ${expected.build} for ${expectedTag}.`);
  }
  return { metadata: expected, build: installedBuild };
}

const tagged = values.tag === undefined ? null : resolveTrackForTag(config, values.tag);
if (values['existing-tags'] !== undefined) {
  if (!tagged || !values.tag) throw new Error('--existing-tags requires --tag.');
  const tags = readFileSync(values['existing-tags'], 'utf8').split('\n').map(line => line.trim()).filter(Boolean);
  validateReleaseTag(tagged.track.tagPrefix, values.tag, tags);
}
const tracks = tagged ? [tagged.track] : Object.values(config.tracks);
const metadataOverride = values.metadata ? resolve(process.cwd(), values.metadata) : undefined;
for (const track of tracks) {
  const { metadata, build } = validateTrack(track, tagged?.metadata.tag, metadataOverride);
  const buildText = track.updater === 'nsh' ? `, NSH build ${build}` : '';
  process.stdout.write(
    `Release track ${track.id} ready: ${metadata.version}, versionCode ${metadata.versionCode}${buildText}\n`,
  );
}
