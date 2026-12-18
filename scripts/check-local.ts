export {};
type Check = [name: string, command: string[]];

const android: Check = ['Android', ['bash', 'scripts/check-android.sh']];
const checks: Check[] = [
  ['Study rules', ['bun', 'test', 'scripts/study.test.ts']],
  ['Release metadata', ['bun', 'scripts/check-release.ts']],
  ['Release versioning', ['bun', 'test', 'scripts/release.test.ts', 'scripts/release-tracks.test.ts']],
  ['Lint rules', ['node', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/lint-rules.test.ts']],
  ['TypeScript lint', ['bun', 'run', 'lint']],
  ['TypeScript', ['bun', 'run', 'typecheck']],
  ['Portrait assets', ['bun', 'scripts/check-apk-size.ts']],
  ['Character palettes', ['bun', 'scripts/generate-character-palettes.ts', '--check']],
  ['Translations', ['bun', 'scripts/check-locales.ts']],
  ['Silent interface updates', ['bun', 'test', 'scripts/silent-ota.test.ts']],
  ['Widget model', ['bun', 'scripts/check-widget-model.ts']],
  ['Friends leaderboard', ['bun', 'scripts/check-friends.ts']],
  ['Effect error reporting', ['bun', 'scripts/check-effect-reporting.ts']],
  ['Widget refresh', ['bun', 'scripts/check-widget-refresh.ts']],
];

async function run([name, command]: Check) {
  console.log(`Running ${name}…`);
  const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
  console.log([`\n${name} ${status === 0 ? 'passed' : `failed (exit ${status})`}`, output].filter(Boolean).join('\n'));
  return status;
}

const shellStatus = await run(['NSH bundle', ['bun', 'scripts/build-nsh.ts', '--check']]);
if (shellStatus) process.exit(shellStatus);

checks.push(android);
const statuses = await Promise.all(checks.map(run));
if (statuses.some((status) => status !== 0)) process.exitCode = 1;
