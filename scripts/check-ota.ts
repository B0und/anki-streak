import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import config from '../native-shell/nsh.json';

const dir = process.argv[2] ?? join('dist', 'v' + config.version);
assert.equal(config.updater.url, `https://github.com/B0und/anki-streak/releases/download/v${config.version}/latest.json`);
const apk = join(dir, 'Anki-Streak.apk');
const embedded = execFileSync('unzip', ['-p', apk, 'assets/nsh/assets/nsh-updater.json'], { encoding: 'utf8' });
assert.deepEqual(JSON.parse(embedded), {
  id: config.id, version: config.version, build: config.build, ...config.updater,
});
const manifest = readFileSync(join(dir, 'latest.json'));
const signature = Buffer.from(readFileSync(join(dir, 'latest.json.sig'), 'utf8').trim(), 'base64');
const key = createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(config.updater.publicKey, 'base64')]),
  format: 'der', type: 'spki',
});
assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), manifest]), key, signature));
const update: unknown = JSON.parse(manifest.toString());
assert(update && typeof update === "object" && "id" in update && "package" in update);
const pkg = update.package;
assert(pkg && typeof pkg === "object" && "build" in pkg && typeof pkg.build === "number");
assert("url" in pkg && "size" in pkg && "sha256" in pkg);
assert.equal(update.id, config.id);
assert.equal(pkg.build, config.build, 'The launch manifest must match the APK to prevent a redundant OTA');
assert('version' in pkg && pkg.version === config.version);
assert.equal(pkg.url, new URL('interface.nshpkg', config.updater.url).href);
const bytes = readFileSync(join(dir, 'interface.nshpkg'));
assert.equal(bytes.length, pkg.size);
assert.equal(createHash('sha256').update(bytes).digest('hex'), pkg.sha256);
console.log('Verified embedded NSH configuration, signed manifest and OTA package digest for build', pkg.build);
