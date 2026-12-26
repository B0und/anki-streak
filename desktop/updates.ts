import { createHash, createPublicKey, verify } from 'node:crypto';
import { lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Schema } from 'effect';
import config from '../native-shell/nsh.json';

export const platform = 'linux-' + process.arch;
export const manifest = platform + '.json';
export const feed = new URL('../../download/linux-feed/', config.updater.url);
export const signedBytes = (payload: string) => Buffer.from('anki-streak-linux-v1\0' + payload);
export const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
export const asset = (version: string) => 'anki-streak-' + platform + '-' + version;

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  id: Schema.Literal(config.id), platform: Schema.Literal(platform),
  version: Schema.String.check(Schema.isPattern(/^\d+\.\d+\.\d+$/)),
  size: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 * 1024 * 1024 })),
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
})));
type Offer = ReturnType<typeof decode>;
type View = { status: 'checking' | 'current' | 'available' | 'staged' | 'installed'; version?: string };

export function authenticate(envelope: unknown) {
  const { payload, signature } = Schema.decodeUnknownSync(Schema.Struct({
    payload: Schema.String, signature: Schema.String,
  }))(envelope);
  const key = createPublicKey({
    format: 'der', type: 'spki',
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(config.updater.publicKey, 'base64')]),
  });
  if (!verify(null, signedBytes(payload), key, Buffer.from(signature, 'base64'))) throw new Error('Bad signature');
  return decode(payload);
}

async function latest() {
  const response = await fetch(new URL(manifest, feed), { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Feed unavailable');
  const offer = authenticate(await response.json());
  return Bun.semver.order(offer.version, config.version) > 0 ? offer : null;
}

async function matches(path: string, offer: Offer) {
  const info = await lstat(path, { throwIfNoEntry: false });
  return info?.isFile() && info.uid === process.getuid?.() && info.size === offer.size
    && digest(await readFile(path)) === offer.sha256;
}

async function stage(path: string, offer: Offer) {
  if (await matches(path, offer)) return;
  const response = await fetch(new URL(asset(offer.version), feed), { signal: AbortSignal.timeout(120_000) });
  if (!response.ok || !response.body) throw new Error('Download failed');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > offer.size) throw new Error('Oversized update');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (size !== offer.size || digest(bytes) !== offer.sha256) throw new Error('Invalid download');
  await rm(path, { force: true });
  await writeFile(path, bytes, { flag: 'wx', mode: 0o755 });
}

export function createUpdater(executable: string, emit: (view: View) => void) {
  const staged = executable + '.update';
  let busy = false;
  let installed = false;
  let offer: Offer | null = null;
  async function run(action: 'auto' | 'check' | 'install') {
    if (busy || installed) return;
    busy = true;
    emit({ status: 'checking' });
    try {
      if (action !== 'install') offer = await latest();
      if (!offer) return emit({ status: 'current' });
      const { version } = offer;
      if (action === 'check') return emit({ status: 'available', version });
      const app = await lstat(executable);
      const dir = await lstat(dirname(executable));
      if (!app.isFile() || app.uid !== process.getuid?.() || dir.uid !== app.uid || (dir.mode & 0o022)) {
        throw new Error('Use a private installation directory');
      }
      await stage(staged, offer);
      if (action === 'auto') return emit({ status: 'staged', version });
      if (!await matches(staged, offer)) throw new Error('Invalid update');
      await rename(staged, executable);
      installed = true;
      emit({ status: 'installed', version });
    } finally {
      busy = false;
    }
  }
  return { check: (automatic: boolean) => run(automatic ? 'auto' : 'check'), install: () => run('install') };
}
