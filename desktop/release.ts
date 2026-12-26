import { createPrivateKey, sign } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import config from '../native-shell/nsh.json';
import { asset, authenticate, digest, manifest, platform, signedBytes } from './updates';

const out = join(import.meta.dir, 'build', 'release');
const bytes = await readFile(join(import.meta.dir, 'build', 'anki-streak'));
const keyFile = process.argv[2] ?? join(homedir(), '.config/anki-streak/signing/nsh/update.secret');
const seed = Buffer.from((await readFile(keyFile, 'utf8')).trim(), 'base64');
if (seed.length !== 32) throw new Error('Expected a 32-byte signing seed');
const key = createPrivateKey({
  format: 'der', type: 'pkcs8',
  key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
});
const { version, id } = config;
const payload = JSON.stringify({ id, platform, version, size: bytes.length, sha256: digest(bytes) });
const envelope = { payload, signature: sign(null, signedBytes(payload), key).toString('base64') };
authenticate(envelope);
await mkdir(out, { recursive: true });
await writeFile(join(out, asset(version)), bytes, { mode: 0o755 });
await writeFile(join(out, manifest), JSON.stringify(envelope) + '\n');
