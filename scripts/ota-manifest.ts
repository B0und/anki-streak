import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Schema } from 'effect';
import { interfaceRevisionForBuild, type nshMetadataSchema } from './release-meta';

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

export function readOtaManifest(dir: string, metadata: typeof nshMetadataSchema.Type) {
  const manifest = readFileSync(join(dir, 'latest.json'));
  const signature = Buffer.from(readFileSync(join(dir, 'latest.json.sig'), 'utf8').trim(), 'base64');
  const key = createPublicKey({
    key: Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'),
      Buffer.from(metadata.updater.publicKey, 'base64'),
    ]),
    format: 'der', type: 'spki',
  });
  assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), manifest]), key, signature),
    'Invalid OTA manifest signature.');
  const update = Schema.decodeUnknownSync(Schema.fromJsonString(otaManifestSchema))(manifest.toString('utf8'));
  assert.equal(update.id, metadata.id);
  assert.equal(update.package.version, metadata.version);
  assert.notEqual(interfaceRevisionForBuild(metadata.version, update.package.build), null,
    'Manifest build is outside the release slot range.');
  assert(['interface.nshpkg', `interface-${update.package.build}.nshpkg`]
    .some((name) => new URL(name, metadata.updater.url).href === update.package.url),
  'Unexpected OTA package URL.');
  return update;
}
