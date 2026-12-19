import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

const apkBudget = 40_000_000;
const bytes = new Intl.NumberFormat('en-US');

function checkApk(path: string) {
  const size = statSync(path).size;
  if (size > apkBudget) {
    throw new Error(`The signed APK is ${bytes.format(size)} bytes. The APK budget is ${bytes.format(apkBudget)} bytes.`);
  }
  const listing = execFileSync('unzip', ['-Z', '-1', path], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  });
  const entries = listing.split('\n').filter(Boolean);
  const runtimes = entries.filter((name) => /^lib\/[^/]+\/libnsh\.so$/.test(name));
  if (runtimes.length !== 1 || !entries.includes('assets/nsh/bundle.nshc')) {
    throw new Error('The APK must include one Android NSH runtime and its bytecode bundle.');
  }
  process.stdout.write(`Signed APK ${bytes.format(size)} of ${bytes.format(apkBudget)} bytes.\n`);
}

try {
  const [, , apk, extra] = process.argv;
  const usage = 'Usage: bun release/apk-size.ts <apk>';
  if (apk === '--help' || apk === '-h') process.stdout.write(`${usage}\n`);
  else if (!apk || extra) throw new Error(usage);
  else checkApk(resolve(apk));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
