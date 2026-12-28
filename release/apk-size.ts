// @effect-diagnostics unstableApiUsage:off -- Pinned Bun services for artifact checks.
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { capture, ReleaseError } from './command';
import { Effect, FileSystem } from 'effect';
import { resolve } from 'node:path';

const apkBudget = 40_000_000;
const bytes = new Intl.NumberFormat('en-US');

const checkApk = Effect.fn('Release.checkApk')(function*(path: string) {
  const fs = yield* FileSystem.FileSystem;
  const size = Number((yield* fs.stat(path)).size);
  if (size > apkBudget) {
    return yield* new ReleaseError({ message: `The signed APK is ${bytes.format(size)} bytes. The APK budget is ${bytes.format(apkBudget)} bytes.` });
  }
  const listing = yield* capture(['unzip', '-Z', '-1', path], { ...process.env, LC_ALL: 'C' });
  const entries = listing.split('\n').filter(Boolean);
  const runtimes = entries.filter((name) => /^lib\/[^/]+\/libnsh\.so$/.test(name));
  if (runtimes.length !== 1 || !entries.includes('assets/nsh/bundle.nshc')) {
    return yield* new ReleaseError({ message: 'The APK must include one Android NSH runtime and its bytecode bundle.' });
  }
  if (!entries.includes(runtimes[0]?.replace('libnsh.so', 'libstreak_native.so') ?? '')) {
    return yield* new ReleaseError({ message: 'The APK must include the study policy for the NSH runtime ABI.' });
  }
  process.stdout.write(`Signed APK ${bytes.format(size)} of ${bytes.format(apkBudget)} bytes.\n`);
});

const main = Effect.gen(function*() {
  const [, , apk, extra] = process.argv;
  const usage = 'Usage: bun release/apk-size.ts <apk>';
  if (apk === '--help' || apk === '-h') {
    process.stdout.write(`${usage}\n`);
    return;
  }
  if (!apk || extra) return yield* new ReleaseError({ message: usage });
  yield* checkApk(resolve(apk));
});

BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
