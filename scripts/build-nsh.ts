import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '0.9.0';
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = join(root, '.nsh-build', version);
const cli = join(cache, 'nsh', 'bin', 'nsh');
const artifact = join(cache, 'maven', 'com', 'longbridge', 'nsh', version);

function run(command: string[], cwd = root) {
  const result = Bun.spawnSync(command, { cwd, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} exited with status ${result.exitCode}`);
}

async function download(name: string, digest: string) {
  const file = join(cache, name);
  const exists = await Bun.file(file).exists();
  const input = exists ? file : `${file}.${process.pid}.partial`;
  if (!exists) {
    const url = `https://github.com/longbridge/nsh/releases/download/v${version}/${name}`;
    run(['curl', '--fail', '--location', '--retry', '2', '--silent', '--show-error', url, '-o', input]);
  }
  const data = await Bun.file(input).arrayBuffer();
  if (createHash('sha256').update(new Uint8Array(data)).digest('hex') !== digest) {
    throw new Error(`Invalid NSH release artifact: ${name}`);
  }
  if (!exists) renameSync(input, file);
  return file;
}

mkdirSync(cache, { recursive: true });
if (!await Bun.file(cli).exists()) {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('The NSH beta build requires Linux x86_64.');
  const archive = await download('nsh-linux-x86_64.tar.gz', 'd6fd87bed647299bafbe81da9b1f5d65a035e4c8af420a237c285cbd632cd200');
  run(['tar', '-xzf', archive, 'nsh/bin/nsh'], cache);
}

const aar = join(artifact, `nsh-${version}.aar`);
if (!await Bun.file(aar).exists()) {
  const archive = await download('nsh-embed-android.zip', 'aee36e3f63a01d04aee601e3437a744e6c2cc01aa27a85eaaf7c224f50f1e818');
  run(['unzip', '-o', archive, 'nsh-embed-android/nsh.aar'], cache);
  mkdirSync(artifact, { recursive: true });
  writeFileSync(join(artifact, `nsh-${version}.pom`),
    `<project><modelVersion>4.0.0</modelVersion><groupId>com.longbridge</groupId><artifactId>nsh</artifactId><version>${version}</version><packaging>aar</packaging></project>\n`);
  renameSync(join(cache, 'nsh-embed-android', 'nsh.aar'), aar);
}

run(['bun', 'scripts/prepare-shell.ts']);
if (process.argv.includes('--check')) {
  run([cli, 'check', 'native-shell']);
  run([cli, 'test', 'native-shell']);
}
const bundle = join(root, '.nsh-build', 'assets', 'nsh');
run([cli, 'build', 'native-shell', '--release', '--out', bundle]);
copyFileSync(join(root, 'native-shell', 'LICENSE-APACHE'), join(bundle, 'LICENSE-APACHE'));
copyFileSync(join(root, 'native-shell', 'LICENSE-LUCIDE'), join(bundle, 'LICENSE-LUCIDE'));
const { default: config } = await import('../native-shell/nsh.json');
mkdirSync(join(bundle, 'assets'), { recursive: true });
writeFileSync(join(bundle, 'assets', 'nsh-updater.json'), JSON.stringify({
  id: config.id, version: config.version, build: config.build, ...config.updater,
}));
