// @effect-diagnostics unstableApiUsage:off -- Pinned Bun services for artifact checks.
import { BunServices } from '@effect/platform-bun';
import { capture, ReleaseError } from './command';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Effect, FileSystem, Schema } from 'effect';
import { packageAssetName, verifyInterface, versionedApkName } from './manifest';
import { artifactBaseUrl, basicMetadataSchema, betaFeedUrl, interfaceBuildScheme, interfaceRevisionForBuild, nshMetadataSchema, stableFeedUrl, validateReleaseTag } from './metadata';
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
    const scheme = app.build === undefined ? null : interfaceBuildScheme(metadata.version, app.build);
    if (app.build !== undefined && app.build !== metadata.build) {
      assert.equal(scheme, 'legacy', 'Tagged build must be the APK launch build.');
      assert.notEqual(interfaceRevisionForBuild(metadata.version, app.build), null, 'Tagged build is outside the release build slots.');
    }
    if (nsh) {
      assert.equal(nsh.id, track.applicationId);
      if (scheme === 'current' || app.build === metadata.build) {
        assert.equal(nsh.updater.url, metadata.updaterUrl,
          'Tagged metadata must use the rolling stable feed URL.');
      } else {
        assert(nsh.updater.url === metadata.updaterUrl || nsh.updater.url === `${artifactBaseUrl(metadata.tag)}/latest.json`,
          'Tagged metadata must use the rolling stable feed URL (or its legacy tag feed).');
      }
      yield* verifyInterface(resolve(values.artifacts), { ...nsh, tag: metadata.tag }, track.apk);
    }
  }

  process.stdout.write(`${JSON.stringify({
    ...metadata,
    prerelease: metadata.channel === 'beta',
    publishLatest: track.githubLatest && metadata.channel === 'stable',
    versionedApk: track.updater === 'nsh' ? versionedApkName(track.apk, metadata.version) : null,
    package: track.updater === 'nsh' ? packageAssetName(metadata.build) : null,
    feedUrl: metadata.channel === 'beta' ? betaFeedUrl : stableFeedUrl,
    artifactBaseUrl: artifactBaseUrl(metadata.tag),
    track,
  }, null, 2)}\n`);
});
await Effect.runPromise(info.pipe(Effect.provide(BunServices.layer)));
