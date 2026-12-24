// @effect-diagnostics unstableApiUsage:off -- Pinned Bun platform services for local tooling.
import { BunFileSystem } from '@effect/platform-bun';
import { Effect, FileSystem } from 'effect';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const portraitBudget = 800_000;
const portraitDirectory = fileURLToPath(new URL('../../modules/anki-activity/android/src/main/res/drawable-nodpi/', import.meta.url));
const bytes = new Intl.NumberFormat('en-US');

function isLosslessWebp(data: Buffer) {
  if (data.length < 12 || data.toString('ascii', 0, 4) !== 'RIFF'
    || data.toString('ascii', 8, 12) !== 'WEBP' || data.readUInt32LE(4) + 8 !== data.length) return false;

  const images: string[] = [];
  let offset = 12;
  while (offset + 8 <= data.length) {
    const chunk = data.toString('ascii', offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    if (['VP8 ', 'VP8L', 'ANIM', 'ANMF'].includes(chunk)) images.push(chunk);
    offset += 8 + length + (length % 2);
  }
  return offset === data.length && images.length === 1 && images[0] === 'VP8L';
}

const validate = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem;
  const seen = new Map<string, string>();
  let total = 0;
  for (const name of (yield* fs.readDirectory(portraitDirectory)).toSorted()) {
    if (!/_(waiting|happy)(\.[^.]+)?$/.test(name)) continue;
    const data = Buffer.from(yield* fs.readFile(resolve(portraitDirectory, name)));
    if (data.length > portraitBudget) {
      throw new Error(`${name} is ${bytes.format(data.length)} bytes. The portrait budget is ${bytes.format(portraitBudget)} bytes.`);
    }
    const metadata = yield* Effect.tryPromise(() => sharp(data).metadata()).pipe(Effect.option);
    if (!name.endsWith('.webp') || metadata._tag === 'None' || metadata.value.format !== 'webp' || !isLosslessWebp(data)) throw new Error(`${name} must be a lossless WebP portrait.`);
    const digest = createHash('sha256').update(data).digest('hex');
    const duplicate = seen.get(digest);
    if (duplicate) throw new Error(`${name} duplicates ${duplicate}. Reuse the same drawable.`);
    seen.set(digest, name);
    total += data.length;
  }
  if (!seen.size) throw new Error('No character portraits found.');
  process.stdout.write(`${seen.size} lossless portraits checked (${bytes.format(total)} bytes).\n`);
});
await Effect.runPromise(validate.pipe(Effect.provide(BunFileSystem.layer)));
