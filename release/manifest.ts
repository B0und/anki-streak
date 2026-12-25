// @effect-diagnostics unstableApiUsage:off -- Pinned Effect filesystem for signed artifact validation.
import { capture } from './command';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { basename, join } from 'node:path';
import { Effect, FileSystem, Schema } from 'effect';
import {
  artifactBaseUrl,
  interfaceBuildScheme,
  interfaceRevisionForBuild,
  type nshMetadataSchema,
} from './metadata';

export const nshRuntimeVersion = '0.11.0';
export const androidPlatform = 'android-aarch64';

export type ManifestMetadata = (typeof nshMetadataSchema.Type) & { readonly tag: string };

const versionedApkPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*-\d+\.\d+\.\d+(?:-beta\.[1-9]\d*)?-android-aarch64\.apk$/;

export function versionedApkName(legacyApk: string, version: string): string {
  return `${legacyApk.replace(/\.apk$/, '')}-${version}-${androidPlatform}.apk`;
}

export function packageAssetName(build: number): string {
  return `interface-${build}.nshpkg`;
}

export function releaseAssetNames(track: { apk: string }, metadata: { version: string; build: number }): string[] {
  return [
    track.apk,
    versionedApkName(track.apk, metadata.version),
    'SHA256SUMS.txt',
    packageAssetName(metadata.build),
    'latest.json',
    'latest.json.sig',
  ];
}

const platformAssetSchema = Schema.StructWithRest(
  Schema.Struct({
    url: Schema.String,
    sha256: Schema.optional(Schema.NullOr(Schema.String)),
    size: Schema.optional(Schema.NullOr(Schema.Number)),
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

const packageAssetSchema = Schema.StructWithRest(
  Schema.Struct({
    version: Schema.String,
    build: Schema.Number,
    url: Schema.String,
    sha256: Schema.String,
    size: Schema.Number,
    minRuntime: Schema.String,
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

export const otaManifestSchema = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String,
    version: Schema.String,
    platforms: Schema.optional(Schema.Record(Schema.String, platformAssetSchema)),
    package: packageAssetSchema,
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

export const readOtaManifest = Effect.fn('Release.readOtaManifest')(function*(dir: string, metadata: ManifestMetadata) {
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
  assert.equal(update.version, metadata.version, 'Manifest version does not match the release metadata.');
  assert.equal(update.package.version, metadata.version, 'Package version does not match the release metadata.');
  assert.notEqual(interfaceRevisionForBuild(metadata.version, update.package.build), null,
    'Manifest build is outside the release slot range.');
  const base = artifactBaseUrl(metadata.tag);
  const scheme = interfaceBuildScheme(metadata.version, update.package.build);
  const packageNames = scheme === 'current'
    ? [packageAssetName(update.package.build)]
    : [packageAssetName(update.package.build), 'interface.nshpkg'];
  assert(packageNames.some((name) => `${base}/${name}` === update.package.url),
    'Unexpected OTA package URL.');
  return update;
});

export const verifyApkUpdaterConfig = Effect.fn('Release.verifyApkUpdaterConfig')(function*(apk: string, metadata: typeof nshMetadataSchema.Type) {
  const embedded = yield* capture(['unzip', '-p', apk, 'assets/nsh/assets/nsh-updater.json']);
  assert.deepEqual(yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(embedded), {
    id: metadata.id, version: metadata.version, build: metadata.build, ...metadata.updater,
  }, 'The APK embeds a different updater configuration.');
});

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const verifyFile = Effect.fn('Release.verifyManifestFile')(function*(path: string, sha256: string, size: number, what: string) {
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* fs.readFile(path);
  assert.equal(bytes.length, size, `${what} size differs from the signed manifest.`);
  assert.equal(sha256Hex(bytes), sha256.toLowerCase(), `${what} digest differs from the signed manifest.`);
});

export const verifyInterface = Effect.fn('Release.verifyInterface')(function*(dir: string, metadata: ManifestMetadata, apk?: string) {
  if (apk) yield* verifyApkUpdaterConfig(join(dir, apk), metadata);
  const manifest = yield* readOtaManifest(dir, metadata);
  const pkg = manifest.package;
  const scheme = interfaceBuildScheme(metadata.version, pkg.build);
  assert.equal(pkg.build, metadata.build, 'The manifest targets a different build.');
  const platforms = manifest.platforms ?? {};
  const platformKeys = Object.keys(platforms);
  const currentFormat = scheme === 'current' || platformKeys.length > 0;
  const base = artifactBaseUrl(metadata.tag);
  if (currentFormat) {
    assert.equal(pkg.minRuntime, nshRuntimeVersion,
      `The package must require runtime ${nshRuntimeVersion} so older clients update through an APK.`);
    const name = packageAssetName(pkg.build);
    assert.equal(pkg.url, `${base}/${name}`, 'Unexpected package URL.');
    yield* verifyFile(join(dir, name), pkg.sha256, pkg.size, name);
    assert.deepEqual(platformKeys, [androidPlatform],
      `The manifest must offer exactly the ${androidPlatform} APK.`);
    const platform = platforms[androidPlatform];
    assert(platform, `The manifest is missing the ${androidPlatform} APK.`);
    const platformSha = platform.sha256;
    const platformSize = platform.size;
    assert(typeof platformSha === 'string', 'The APK entry is missing sha256.');
    assert(typeof platformSize === 'number', 'The APK entry is missing size.');
    assert(/^[0-9a-f]{64}$/i.test(platformSha), 'The APK entry has an invalid sha256.');
    assert(Number.isInteger(platformSize) && platformSize >= 0, 'The APK entry has an invalid size.');
    const urlName = basename(platform.url);
    assert.equal(platform.url, `${base}/${urlName}`, 'Unexpected APK URL.');
    const expectedName = apk
      ? versionedApkName(apk, metadata.version)
      : urlName;
    assert.match(expectedName, versionedApkPattern, 'Unexpected versioned APK name.');
    assert(expectedName.endsWith(`-${metadata.version}-android-aarch64.apk`), 'The APK name has another version.');
    assert.equal(urlName, expectedName,
      `The manifest must offer the versioned ${androidPlatform} APK ${expectedName}.`);
    const versionedPath = join(dir, expectedName);
    yield* verifyFile(versionedPath, platformSha, platformSize, expectedName);
    yield* verifyApkUpdaterConfig(versionedPath, metadata);
  } else {
    const name = basename(pkg.url);
    assert.equal(pkg.url, `${base}/${name}`, 'Unexpected package URL.');
    yield* verifyFile(join(dir, name), pkg.sha256, pkg.size, name);
  }
});
