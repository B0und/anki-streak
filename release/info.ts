import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Schema } from 'effect';
import { verifyInterface } from './manifest';
import { basicMetadataSchema, nshMetadataSchema, validateReleaseTag } from './metadata';
import { parseTracksConfigText, resolveTrackForTag } from './tracks';

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    tag: { type: 'string' },
    'from-git': { type: 'boolean' },
    'existing-tags': { type: 'string' },
    artifacts: { type: 'string' },
  },
});
const tag = values.tag;
if (!tag) throw new Error('Expected --tag TAG');

function source(path: string) {
  return values['from-git']
    ? execFileSync('git', ['show', `refs/tags/${tag}:${path}`], { encoding: 'utf8' })
    : readFileSync(join(import.meta.dir, '..', path), 'utf8');
}

const { track, metadata } = resolveTrackForTag(parseTracksConfigText(source('release-tracks.json')), tag);
if (values['existing-tags']) {
  const tags = readFileSync(values['existing-tags'], 'utf8').split('\n').filter(Boolean);
  validateReleaseTag(track.tagPrefix, tag, tags);
}
if (values.artifacts) {
  const text = source(track.metadata);
  const nsh = track.updater === 'nsh'
    ? Schema.decodeUnknownSync(Schema.fromJsonString(nshMetadataSchema))(text)
    : undefined;
  const app = nsh ?? Schema.decodeUnknownSync(Schema.fromJsonString(basicMetadataSchema))(text);
  assert.equal(app.version, metadata.version, 'Tagged app version does not match the release tag.');
  if (app.build !== undefined) assert.equal(app.build, metadata.build, 'Tagged build must be the APK launch build.');
  if (nsh) {
    assert.equal(nsh.id, track.applicationId);
    assert.equal(nsh.updater.url, metadata.updaterUrl);
    verifyInterface(values.artifacts, nsh, track.apk);
  }
}

process.stdout.write(`${JSON.stringify({
  ...metadata,
  prerelease: metadata.channel === 'beta',
  publishLatest: track.githubLatest && metadata.channel === 'stable',
  track,
}, null, 2)}\n`);
