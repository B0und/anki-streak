// @effect-diagnostics unstableApiUsage:off -- Pinned Effect filesystem for signed artifact validation.
import { capture } from './command';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { join } from 'node:path';
import { Effect, FileSystem, Schema } from 'effect';
import { interfaceRevisionForBuild, type nshMetadataSchema } from './metadata';

export const otaManifestSchema = Schema.StructWithRest(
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

export const readOtaManifest = Effect.fn('Release.readOtaManifest')(function*(dir: string, metadata: typeof nshMetadataSchema.Type) {
  const fs = yield* FileSystem.FileSystem;
  const manifest = Buffer.from(yield* fs.readFile(join(dir, 'latest.json')));
  const signature = Buffer.from((yield* fs.readFileString(join(dir, 'latest.json.sig'))).trim(), 'base64');
  const key = createPublicKey({
    key: Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'),
      Buffer.from(metadata.updater.publicKey, 'base64'),
    ]),
    format: 'der', type: 'spki',
  });
  assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), manifest]), key, signature),
    'Invalid OTA manifest signature.');
  const update = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(otaManifestSchema))(manifest.toString('utf8'));
  assert.equal(update.id, metadata.id);
  assert.equal(update.package.version, metadata.version);
  assert.notEqual(interfaceRevisionForBuild(metadata.version, update.package.build), null,
    'Manifest build is outside the release slot range.');
  assert(['interface.nshpkg', `interface-${update.package.build}.nshpkg`]
    .some((name) => new URL(name, metadata.updater.url).href === update.package.url),
  'Unexpected OTA package URL.');
  return update;
});

export const verifyApkUpdaterConfig = Effect.fn('Release.verifyApkUpdaterConfig')(function*(apk: string, metadata: typeof nshMetadataSchema.Type) {
  const embedded = yield* capture(['unzip', '-p', apk, 'assets/nsh/assets/nsh-updater.json']);
  assert.deepEqual(yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(embedded), {
    id: metadata.id, version: metadata.version, build: metadata.build, ...metadata.updater,
  }, 'The APK embeds a different updater configuration.');
});

export const verifyInterface = Effect.fn('Release.verifyInterface')(function*(dir: string, metadata: typeof nshMetadataSchema.Type, apk?: string) {
  if (apk) {
    yield* verifyApkUpdaterConfig(join(dir, apk), metadata);
  }
  const { package: pkg } = yield* readOtaManifest(dir, metadata);
  const name = apk ? 'interface.nshpkg' : `interface-${metadata.build}.nshpkg`;
  assert.equal(pkg.build, metadata.build, 'The manifest targets a different build.');
  assert.equal(pkg.url, new URL(name, metadata.updater.url).href, 'Unexpected package URL.');
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* fs.readFile(join(dir, name));
  assert.equal(bytes.length, pkg.size, 'Package size differs from the signed manifest.');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pkg.sha256, 'Package digest differs from the signed manifest.');
});
