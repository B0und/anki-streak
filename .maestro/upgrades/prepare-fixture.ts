import { Effect, Schema } from 'effect';
import { $ } from 'bun';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import config from '../../native-shell/nsh.json';
import { buildForVersion } from '../../release/metadata';

const root = resolve(import.meta.dir, '../..');

function replaceFixtureMarker(source: string, marker: string, replacement: string, label: string) {
  const first = source.indexOf(marker);
  if (first < 0) throw new Error(`Review the ${label} fixture marker: ${marker}`);
  if (source.indexOf(marker, first + marker.length) !== -1) {
    throw new Error(`Expected exactly one ${label} fixture marker: ${marker}`);
  }
  const updated = source.slice(0, first) + replacement + source.slice(first + marker.length);
  if (updated === source || !updated.includes(replacement)) {
    throw new Error(`Could not apply the ${label} fixture marker: ${marker}`);
  }
  return updated;
}

const output = mkdtempSync(join(tmpdir(), 'anki-upgrades-'));
const repo = join(output, 'app');
const baseline = join(output, '.baseline-0.9');
const keys = join(output, 'keys');
const nsh = join(root, '.nsh-build/0.11.0/nsh/bin/nsh');
const base = 'http://127.0.0.1:9443';
const androidAbi = 'x86_64';
const androidPlatform = 'android-x86_64';
const baselineRef = '25994a0';
const buildBaseline = process.env.UPGRADE_BASELINE === '1';
process.stdout.write(`Disposable fixture directory ${output}\n`);
mkdirSync(keys, { mode: 0o700 });
try {
  for (const name of ['root', 'release', 'update']) await $`${nsh} keygen ${keys}/${name}`.quiet();
  await $`${nsh} certify --root ${keys}/root.secret --key ${keys}/release.pub --apps ${config.id} --days 7 --out ${keys}/release.cert`;
  await $`keytool -genkeypair -keystore ${keys}/test.p12 -storepass disposable -alias test -keyalg RSA -validity 7 -dname CN=Maestro`;
  const updatePublic = (await Bun.file(keys + '/update.pub').text()).trim();
  const rootPublic = (await Bun.file(keys + '/root.pub').text()).trim();
  const updater = {
    url: base + '/latest.json',
    channels: { beta: base + '/beta/latest.json' },
    publicKey: updatePublic,
    packages: { roots: [rootPublic] },
  };

  for (const path of ['Cargo.toml', 'Cargo.lock', 'crates', 'tools', 'src', 'modules', 'host', 'native-shell', 'bun.lock', 'package.json', 'tsconfig.json', 'lingui.config.ts']) {
    cpSync(join(root, path), join(repo, path), {
      recursive: true,
      filter: file => !/\/(build|\.gradle|\.kotlin|\.cxx|\.nsh|generated|node_modules)$/.test(file),
    });
  }
  symlinkSync(root + '/node_modules', repo + '/node_modules');
  mkdirSync(repo + '/.nsh-build');
  symlinkSync(root + '/.nsh-build/0.11.0', repo + '/.nsh-build/0.11.0');

  async function configure(version: string, revision = 0) {
    const build = await Effect.runPromise(buildForVersion(version, revision));
    await Bun.write(repo + '/native-shell/nsh.json', JSON.stringify({ ...config, version, build, updater }, null, 2) + '\n');
    return build;
  }

  async function apk(version: string, name: string, revision = 0) {
    await configure(version, revision);
    await $`bash tools/gradle.sh assembleE2e -PnshAbi=${androidAbi} -Pandroid.injected.signing.store.file=${keys}/test.p12 -Pandroid.injected.signing.store.password=disposable -Pandroid.injected.signing.key.alias=test -Pandroid.injected.signing.key.password=disposable`.cwd(repo);
    await $`cp ${repo}/host/build/outputs/apk/e2e/AnkiStreak-e2e.apk ${output}/${name}.apk`;
  }

  // Publish a signed NSH manifest carrying both the x86_64 APK and the OTA package.
  async function publishFeed(directory: string, apkPath: string, version: string, revision: number) {
    const build = await configure(version, revision);
    await $`bun tools/nsh/prepare.ts`.cwd(repo);
    const feed = join(directory, 'feed');
    mkdirSync(feed, { recursive: true });
    const pkg = join(feed, `interface-${build}.nshpkg`);
    await $`${nsh} publish ${repo}/native-shell --key ${keys}/release.secret --cert ${keys}/release.cert --min-runtime 0.11.0 --source-map none -o ${pkg}`.cwd(repo);
    await $`${nsh} verify ${pkg} --root ${keys}/root.pub`.cwd(repo);
    const archive = `Anki-Streak-${version}-${androidPlatform}.apk`;
    cpSync(apkPath, join(feed, archive));
    await $`${nsh} update-manifest --entry ${repo}/native-shell --key ${keys}/update.secret --package ${pkg} --base-url ${base} -o ${feed} ${join(feed, archive)}`.cwd(repo);
    const beta = join(feed, 'beta');
    mkdirSync(beta, { recursive: true });
    cpSync(join(feed, 'latest.json'), join(beta, 'latest.json'));
    cpSync(join(feed, 'latest.json.sig'), join(beta, 'latest.json.sig'));
    return build;
  }

  async function baselineApk() {
    mkdirSync(baseline, { recursive: true });
    const archive = join(output, '.baseline-0.9.tar');
    await $`git -C ${root} archive ${baselineRef} -o ${archive}`.quiet();
    await $`tar -xf ${archive} -C ${baseline}`.quiet();
    rmSync(archive);
    symlinkSync(root + '/node_modules', baseline + '/node_modules');
    mkdirSync(baseline + '/.nsh-build', { recursive: true });
    if (existsSync(join(root, '.nsh-build/0.9.0/nsh/bin/nsh'))) {
      symlinkSync(join(root, '.nsh-build/0.9.0'), baseline + '/.nsh-build/0.9.0');
    } else {
      await $`bun tools/nsh/install.ts`.cwd(baseline).quiet();
    }
    const source = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)))(
      await Bun.file(baseline + '/native-shell/nsh.json').text(),
    );
    await Bun.write(
      baseline + '/native-shell/nsh.json',
      JSON.stringify({
        ...source,
        version: '1.13.0',
        build: 113_000_000,
        updater: { url: base + '/latest.json', publicKey: updatePublic, packages: { roots: [rootPublic] } },
      }, null, 2) + '\n',
    );
    await $`bash tools/gradle.sh assembleE2e -PnshAbi=${androidAbi} -Pandroid.injected.signing.store.file=${keys}/test.p12 -Pandroid.injected.signing.store.password=disposable -Pandroid.injected.signing.key.alias=test -Pandroid.injected.signing.key.password=disposable`.cwd(baseline);
    cpSync(baseline + '/host/build/outputs/apk/e2e/AnkiStreak-e2e.apk', join(output, 'old09.apk'));
  }

  await apk('1.13.0', 'old');
  const settings = Bun.file(repo + '/native-shell/Settings.tsx');
  const originalSettings = await settings.text();
  const markerSettings = (label: string) => Bun.write(
    settings,
    replaceFixtureMarker(
      originalSettings,
      " + build()} />",
      ` + build() + ' · ${label}'} />`,
      'Settings',
    ),
  );
  await markerSettings('OTA fixture');
  await apk('1.13.0', 'refreshed', 1);
  await publishFeed(output, join(output, 'refreshed.apk'), '1.13.0', 1);

  await Bun.write(settings, originalSettings);
  await apk('1.13.1', 'new');
  await publishFeed(join(output, 'apk'), join(output, 'new.apk'), '1.13.1', 1);

  const app = Bun.file(repo + '/native-shell/App.tsx');
  const originalApp = await app.text();
  await Bun.write(
    app,
    replaceFixtureMarker(
      originalApp,
      'mount(App);',
      "  throw new Error('Failed trial fixture');",
      'rollback entry point',
    ),
  );
  await publishFeed(join(output, 'rollback'), join(output, 'refreshed.apk'), '1.13.0', 2);
  await Bun.write(app, originalApp);

  if (buildBaseline) await baselineApk();
  if (buildBaseline) process.stdout.write(`Baseline 0.9 fixture ${output}/old09.apk\n`);
  writeFileSync(join(output, 'fixture.json'), JSON.stringify({
    base, androidAbi, androidPlatform, versions: {
      old: '1.13.0', refreshed: '1.13.0', new: '1.13.1', baseline: buildBaseline ? '1.13.0' : null,
    },
  }, null, 2) + '\n');
} finally {
  rmSync(keys, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
  rmSync(baseline, { recursive: true, force: true });
}
