import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReleaseMetadata } from './metadata';
import type { ReleaseTrack } from './tracks';

export type Environment = NodeJS.ProcessEnv;

interface ApkMetadata {
  version: string;
  versionCode: number;
}

const root = fileURLToPath(new URL('../', import.meta.url));

function run(command: string[], env: Environment = process.env) {
  const result = Bun.spawnSync(command, { cwd: root, env, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${command[0]} exited with status ${result.exitCode}`);
}

export function releaseEnvironment(track: ReleaseTrack, metadata: ReleaseMetadata): Environment {
  const env: Environment = { ...process.env };
  const local = join(homedir(), '.local', 'share', 'anki-streak-build');
  if (!env.JAVA_HOME && existsSync(join(local, 'jdk', 'bin', 'java'))) {
    env.JAVA_HOME = join(local, 'jdk');
  }
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && existsSync(join(local, 'sdk'))) {
    env.ANDROID_HOME = join(local, 'sdk');
  }
  if (env.JAVA_HOME) {
    env.PATH = `${join(env.JAVA_HOME, 'bin')}:${env.PATH ?? ''}`;
  }
  env.RELEASE_TRACK = track.id;
  env.RELEASE_APPLICATION_ID = track.applicationId;
  env.RELEASE_TAG = metadata.tag;
  env.RELEASE_VERSION = metadata.version;
  env.RELEASE_VERSION_CODE = String(metadata.versionCode);
  env.RELEASE_BUILD = String(metadata.build);
  env.RELEASE_UPDATER_URL = metadata.updaterUrl;
  return env;
}

export function signingDirectory(): string {
  return join(homedir(), '.config', 'anki-streak', 'signing');
}

export function verifySigningFiles(track: ReleaseTrack) {
  const signing = signingDirectory();
  const keys = [
    join(signing, track.keystore),
    join(signing, track.keystorePassword),
  ];
  if (track.updater === 'nsh') {
    keys.push(
      join(signing, 'nsh', 'release.secret'),
      join(signing, 'nsh', 'release.cert'),
      join(signing, 'nsh', 'root.pub'),
      join(signing, 'nsh', 'update.secret'),
    );
  }
  for (const key of keys) {
    if (!existsSync(key)) throw new Error(`Missing signing file: ${key}`);
  }
}

export function buildTools(env: Environment): string {
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK.');
  const directory = join(sdk, 'build-tools');
  const versions = readdirSync(directory).filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort(Bun.semver.order);
  const newest = versions.at(-1);
  if (!newest) throw new Error(`No Android build-tools were found in ${directory}.`);
  return join(directory, newest);
}

export function inspectApk(tools: string, apk: string) {
  const output = execFileSync(join(tools, 'aapt2'), ['dump', 'badging', apk], { encoding: 'utf8' });
  const line = output.split('\n', 1)[0] ?? '';
  const field = (name: string) => {
    const match = new RegExp(`(?:^| )${name}='([^']*)'`).exec(line);
    const value = match?.[1];
    if (value === undefined) throw new Error(`Could not read ${name} from the APK manifest.`);
    return value;
  };
  return {
    applicationId: field('name'),
    versionCode: Number(field('versionCode')),
    versionName: field('versionName'),
  };
}

export function verifyApk(track: ReleaseTrack, metadata: ApkMetadata, env: Environment, apk: string) {
  const tools = buildTools(env);
  const certificates = execFileSync(join(tools, 'apksigner'), ['verify', '--print-certs', apk], {
    cwd: root, env, encoding: 'utf8',
  });
  const fingerprints = new Set(
    Array.from(certificates.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/gi), (match) => match[1]?.toLowerCase()),
  );
  if (fingerprints.size !== 1 || !fingerprints.has(track.certificateSha256)) {
    throw new Error(`APK certificate does not match the ${track.id} release key.`);
  }
  const actual = inspectApk(tools, apk);
  if (actual.applicationId !== track.applicationId) {
    throw new Error(`APK applicationId ${actual.applicationId} does not match track ${track.id}: ${track.applicationId}`);
  }
  if (actual.versionName !== metadata.version) {
    throw new Error(`APK versionName ${actual.versionName} does not match release ${metadata.version}`);
  }
  if (actual.versionCode !== metadata.versionCode) {
    throw new Error(`APK versionCode ${actual.versionCode} does not match expected ${metadata.versionCode}`);
  }
  if (track.apkSizeCheck) run(['bun', track.apkSizeCheck, apk], env);
  return actual;
}

export function signApk(track: ReleaseTrack, metadata: ApkMetadata, env: Environment, out: string): string {
  const signing = signingDirectory();
  const unsignedApk = join(root, track.unsignedApk);
  if (!existsSync(unsignedApk)) throw new Error(`Build the unsigned APK first: ${unsignedApk}`);
  const apk = join(out, track.apk);
  run([
    join(buildTools(env), 'apksigner'), 'sign',
    '--ks', join(signing, track.keystore),
    '--ks-pass', `file:${join(signing, track.keystorePassword)}`,
    '--out', apk,
    unsignedApk,
  ], env);
  verifyApk(track, metadata, env, apk);
  return apk;
}

export function checksumText(apk: string, name: string): string {
  const digest = createHash('sha256').update(readFileSync(apk)).digest('hex');
  return `${digest}  ${name}\n`;
}
