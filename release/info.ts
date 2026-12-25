// @effect-diagnostics unstableApiUsage:off -- Pinned Bun services for artifact checks.
import { BunServices } from '@effect/platform-bun';
import { capture, ReleaseError } from './command';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Effect, FileSystem, Schema } from 'effect';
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

const info = Effect.gen(function*() {
  if (!tag) return yield* new ReleaseError({ message: 'Expected --tag TAG' });
  const fs = yield* FileSystem.FileSystem;
  const source = (path: string) => values['from-git']
    ? capture(['git', 'show', `refs/tags/${tag}:${path}`])
    : fs.readFileString(join(import.meta.dir, '..', path));

  const config = yield* parseTracksConfigText(yield* source('release-tracks.json'));
  const { track, metadata } = yield* resolveTrackForTag(config, tag);
  if (values['existing-tags']) {
    const tags = (yield* fs.readFileString(values['existing-tags'])).split('\n').filter(Boolean);
    yield* validateReleaseTag(track.tagPrefix, tag, tags);
  }
  if (values.artifacts) {
    const text = yield* source(track.metadata);
    const nsh = track.updater === 'nsh'
      ? yield* Schema.decodeUnknownEffect(Schema.fromJsonString(nshMetadataSchema))(text)
      : undefined;
    const app = nsh ?? (yield* Schema.decodeUnknownEffect(Schema.fromJsonString(basicMetadataSchema))(text));
    assert.equal(app.version, metadata.version, 'Tagged app version does not match the release tag.');
    if (app.build !== undefined) assert.equal(app.build, metadata.build, 'Tagged build must be the APK launch build.');
    if (nsh) {
      assert.equal(nsh.id, track.applicationId);
      assert.equal(nsh.updater.url, metadata.updaterUrl);
      yield* verifyInterface(resolve(values.artifacts), nsh, track.apk);
    }
  }

  process.stdout.write(`${JSON.stringify({
    ...metadata,
    prerelease: metadata.channel === 'beta',
    publishLatest: track.githubLatest && metadata.channel === 'stable',
    track,
  }, null, 2)}\n`);
});
await Effect.runPromise(info.pipe(Effect.provide(BunServices.layer)));
