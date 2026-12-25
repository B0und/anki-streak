import { Effect } from 'effect';
import { $ } from 'bun';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import config from '../../native-shell/nsh.json';
import { buildForVersion } from '../../release/metadata';

const root = resolve(import.meta.dir, '../..');
const output = mkdtempSync(join(tmpdir(), 'anki-upgrades-'));
const repo = join(output, 'app');
const keys = join(output, 'keys');
const nsh = join(root, '.nsh-build/0.9.0/nsh/bin/nsh');
const base = 'http://127.0.0.1:9443';
process.stdout.write(`Disposable fixture directory ${output}\n`);
mkdirSync(keys, { mode: 0o700 });
try {
  for (const name of ['root', 'release', 'update']) await $`${nsh} keygen ${keys}/${name}`.quiet();
  await $`${nsh} certify --root ${keys}/root.secret --key ${keys}/release.pub --apps ${config.id} --days 7 --out ${keys}/release.cert`;
  await $`keytool -genkeypair -keystore ${keys}/test.p12 -storepass disposable -alias test -keyalg RSA -validity 7 -dname CN=Maestro`;
  const updater = {
    url: base + '/latest.json',
    publicKey: (await Bun.file(keys + '/update.pub').text()).trim(),
    packages: { roots: [(await Bun.file(keys + '/root.pub').text()).trim()] },
  };

  for (const path of ['tools', 'src', 'modules', 'host', 'native-shell', 'bun.lock', 'package.json', 'tsconfig.json', 'lingui.config.ts']) {
    cpSync(join(root, path), join(repo, path), {
      recursive: true,
      filter: file => !/\/(build|\.gradle|\.kotlin|\.cxx|\.nsh|generated|node_modules)$/.test(file),
    });
  }
  symlinkSync(root + '/node_modules', repo + '/node_modules');
  mkdirSync(repo + '/.nsh-build');
  symlinkSync(root + '/.nsh-build/0.9.0', repo + '/.nsh-build/0.9.0');

  // Default to manual updates in the fixture. The automatic flow opts in through Settings.
  const updates = Bun.file(repo + '/host/src/main/java/Updates.kt');
  const source = await updates.text();
  const isolated = source.replace('getBoolean("unmetered", true)', 'getBoolean("unmetered", false)')
    .replace('fun checkRelease(stable: Boolean): org.json.JSONObject {', '$&\n    error("current")');
  if (!isolated.includes('error("current")\n    val installed') || !isolated.includes('getBoolean("unmetered", false)')) {
    throw new Error('Review the fixture against the current Android updater.');
  }
  await Bun.write(updates, isolated);

  async function configure(version: string, revision = 0) {
    const build = await Effect.runPromise(buildForVersion(version, revision));
    await Bun.write(repo + '/native-shell/nsh.json', JSON.stringify({ ...config, version, build, updater }));
    return build;
  }

  async function apk(version: string, name: string, revision = 0) {
    await configure(version, revision);
    await $`bash tools/gradle.sh assembleE2e -PnshAbi=x86_64 -Pandroid.injected.signing.store.file=${keys}/test.p12 -Pandroid.injected.signing.store.password=disposable -Pandroid.injected.signing.key.alias=test -Pandroid.injected.signing.key.password=disposable`.cwd(repo);
    await $`cp ${repo}/host/build/outputs/apk/e2e/AnkiStreak-e2e.apk ${output}/${name}.apk`;
  }

  await apk('1.13.0', 'old');
  const settings = Bun.file(repo + '/native-shell/Settings.tsx');
  const original = await settings.text();
  await Bun.write(settings, original.replace(" + build()} />", " + build() + ' · OTA fixture'} />"));
  async function publishFixture(directory: string, revision: number) {
    const build = await configure('1.13.0', revision);
    await $`bun tools/nsh/prepare.ts`.cwd(repo);
    const feed = directory + '/feed';
    mkdirSync(feed, { recursive: true });
    const pkg = feed + '/interface-' + build + '.nshpkg';
    await $`${nsh} publish ${repo}/native-shell --key ${keys}/release.secret --cert ${keys}/release.cert --source-map none -o ${pkg}`;
    await $`${nsh} verify ${pkg} --root ${keys}/root.pub`;
    await $`${nsh} update-manifest --entry ${repo}/native-shell --key ${keys}/update.secret --package ${pkg} --base-url ${base} -o ${feed}`;
  }
  await publishFixture(output, 1);
  await apk('1.13.0', 'refreshed', 1);
  await Bun.write(settings, original);
  await apk('1.13.1', 'new');

  const app = Bun.file(repo + '/native-shell/App.tsx');
  const entry = await app.text();
  if (!entry.includes('  mount(App);')) throw new Error('Review the rollback fixture entry point.');
  await Bun.write(app, entry.replace('  mount(App);', "  throw new Error('Failed trial fixture');"));
  await publishFixture(output + '/rollback', 2);
} finally {
  rmSync(keys, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
}
