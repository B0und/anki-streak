import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '0.11.0';
const root = fileURLToPath(new URL('../../', import.meta.url));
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
  if (process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch)) throw new Error('The NSH build requires Linux x86_64 or ARM64.');
  const archive = process.arch === 'arm64'
    ? await download('nsh-linux-arm64.tar.gz', 'c2b75bdb91ee7eb65af74b26f2a74f7e446e73c6675ef7db9666caea1b7040de')
    : await download('nsh-linux-x86_64.tar.gz', '518c8536ce9c4bbcf47b5827af70404027a2bb7d287c05f1537d0dbbdd4dc287');
  run(['tar', '-xzf', archive, 'nsh/bin/nsh'], cache);
}

const aar = join(artifact, `nsh-${version}.aar`);
if (!process.argv.includes('--cli-only') && !await Bun.file(aar).exists()) {
  const archive = await download('nsh-embed-android.zip', 'b241c14a66efad45cc1ae0eab13db18245f201ba8e853934e26f4dd0cce7820b');
  run(['unzip', '-o', archive, 'nsh-embed-android/nsh.aar'], cache);
  mkdirSync(artifact, { recursive: true });
  writeFileSync(join(artifact, `nsh-${version}.pom`),
    `<project><modelVersion>4.0.0</modelVersion><groupId>com.longbridge</groupId><artifactId>nsh</artifactId><version>${version}</version><packaging>aar</packaging></project>\n`);
  renameSync(join(cache, 'nsh-embed-android', 'nsh.aar'), aar);
}
