// @effect-diagnostics unstableApiUsage:off -- Pinned Effect filesystem for signing prerequisites.
import { capture, ReleaseError, run } from './command';
import { Effect, FileSystem, Stream } from 'effect';
import { createHash } from 'node:crypto';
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

export const releaseEnvironment = Effect.fn('Release.environment')(function*(track: ReleaseTrack, metadata: ReleaseMetadata) {
  const fs = yield* FileSystem.FileSystem;
  const env: Environment = { ...process.env };
  const local = join(homedir(), '.local', 'share', 'anki-streak-build');
  if (!env.JAVA_HOME && (yield* fs.exists(join(local, 'jdk', 'bin', 'java')))) {
    env.JAVA_HOME = join(local, 'jdk');
  }
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && (yield* fs.exists(join(local, 'sdk')))) {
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
});

export function signingDirectory(): string {
  return join(homedir(), '.config', 'anki-streak', 'signing');
}

export const verifySigningFiles = Effect.fn('Release.verifySigningFiles')(function*(track: ReleaseTrack) {
  const fs = yield* FileSystem.FileSystem;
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
    if (!(yield* fs.exists(key))) return yield* new ReleaseError({ message: `Missing signing file: ${key}` });
  }
});

export const buildTools = Effect.fn('Release.buildTools')(function*(env: Environment) {
  const fs = yield* FileSystem.FileSystem;
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT;
  if (!sdk) return yield* new ReleaseError({ message: 'Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK.' });
  const directory = join(sdk, 'build-tools');
  const versions = (yield* fs.readDirectory(directory)).filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort(Bun.semver.order);
  const newest = versions.at(-1);
  if (!newest) return yield* new ReleaseError({ message: `No Android build-tools were found in ${directory}.` });
  return join(directory, newest);
});

export const inspectApk = Effect.fn('Release.inspectApk')(function*(tools: string, apk: string) {
  const output = yield* capture([join(tools, 'aapt2'), 'dump', 'badging', apk]);
  const line = output.split('\n', 1)[0] ?? '';
  const field = Effect.fnUntraced(function*(name: string) {
    const match = new RegExp(`(?:^| )${name}='([^']*)'`).exec(line);
    const value = match?.[1];
    if (value === undefined) return yield* new ReleaseError({ message: `Could not read ${name} from the APK manifest.` });
    return value;
  });
  return {
    applicationId: yield* field('name'),
    versionCode: Number(yield* field('versionCode')),
    versionName: yield* field('versionName'),
  };
});

export const verifyApk = Effect.fn('Release.verifyApk')(function*(track: ReleaseTrack, metadata: ApkMetadata, env: Environment, apk: string) {
  const tools = yield* buildTools(env);
  const certificates = yield* capture([join(tools, 'apksigner'), 'verify', '--print-certs', apk], env);
  const fingerprints = new Set(
    Array.from(certificates.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/gi), (match) => match[1]?.toLowerCase()),
  );
  if (fingerprints.size !== 1 || !fingerprints.has(track.certificateSha256)) {
    return yield* new ReleaseError({ message: `APK certificate does not match the ${track.id} release key.` });
  }
  const actual = yield* inspectApk(tools, apk);
  if (actual.applicationId !== track.applicationId) {
    return yield* new ReleaseError({ message: `APK applicationId ${actual.applicationId} does not match track ${track.id}: ${track.applicationId}` });
  }
  if (actual.versionName !== metadata.version) {
    return yield* new ReleaseError({ message: `APK versionName ${actual.versionName} does not match release ${metadata.version}` });
  }
  if (actual.versionCode !== metadata.versionCode) {
    return yield* new ReleaseError({ message: `APK versionCode ${actual.versionCode} does not match expected ${metadata.versionCode}` });
  }
  if (track.apkSizeCheck) yield* run(['bun', track.apkSizeCheck, apk], env);
  return actual;
});

export const signApk = Effect.fn('Release.signApk')(function*(track: ReleaseTrack, metadata: ApkMetadata, env: Environment, out: string) {
  const signing = signingDirectory();
  const fs = yield* FileSystem.FileSystem;
  const unsignedApk = join(root, track.unsignedApk);
  if (!(yield* fs.exists(unsignedApk))) return yield* new ReleaseError({ message: `Build the unsigned APK first: ${unsignedApk}` });
  const apk = join(out, track.apk);
  yield* run([
    join(yield* buildTools(env), 'apksigner'), 'sign',
    '--ks', join(signing, track.keystore),
    '--ks-pass', `file:${join(signing, track.keystorePassword)}`,
    '--out', apk,
    unsignedApk,
  ], env);
  yield* verifyApk(track, metadata, env, apk);
  return apk;
});

export const checksumText = Effect.fn('Release.checksum')(function*(apk: string, name: string) {
  const fs = yield* FileSystem.FileSystem;
  const hash = createHash('sha256');
  yield* Stream.runForEach(fs.stream(apk), (chunk) => Effect.sync(() => hash.update(chunk)));
  return `${hash.digest('hex')}  ${name}\n`;
});
