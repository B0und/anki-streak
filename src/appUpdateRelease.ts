import { Effect, Schedule, Schema } from 'effect';
import { requireNativeModule } from 'expo';

export const appUpdater = requireNativeModule<{
  addListener(event: 'downloadProgress', listener: (event: unknown) => void): { remove(): void };
  getInstalledBuild(): { version: string; canUpdate: boolean; automatic: boolean };
  setAutomatic(enabled: boolean): void;
  canPrefetch(): boolean;
  canInstallUpdates(): boolean;
  openInstallSettings(): Promise<void>;
  downloadUpdate(tag: string, digest: string, size: number, auto: boolean): Promise<void>;
  installUpdate(tag: string): Promise<void>;
}>('AppUpdate');

const repository = 'B0und/anki-streak';
const apkName = 'Anki-Streak.apk';
const requestTimeoutMs = 15_000;

export const releaseChannels = ['stable', 'beta'] as const;
export type ReleaseChannel = (typeof releaseChannels)[number];

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta\.([1-9]\d*))?$/;

function parseVersion(value: string) {
  const match = versionPattern.exec(value);
  if (!match) return null;
  const [, major, minor, patch, beta] = match;
  const core = [Number(major), Number(minor), Number(patch)];
  const iteration = Number(beta ?? 0);
  if (![...core, iteration].every(Number.isSafeInteger)) return null;
  return { series: `${major}.${minor}.${patch}`, core, iteration };
}

export function releaseChannel(version: string): ReleaseChannel {
  return versionPattern.exec(version)?.[4] ? 'beta' : 'stable';
}

function compareVersions(candidate: readonly number[], installed: readonly number[]) {
  for (const [index, part] of candidate.entries()) {
    const difference = part - (installed[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export type AppUpdate = { tag: string; version: string; digest: string; size: number };

const downloadProgress = Schema.Struct({
  tag: Schema.String,
  bytesReceived: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  bytesPerSecond: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type DownloadProgress = typeof downloadProgress.Type;
export const decodeDownloadProgress = Schema.decodeUnknownOption(downloadProgress);

const apkMetadata = Schema.Struct({
  browser_download_url: Schema.String,
  state: Schema.Literal('uploaded'),
  digest: Schema.String.check(Schema.isPattern(/^sha256:[0-9a-f]{64}$/)),
  size: Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(128 * 1024 * 1024)),
});
const releaseWithAssets = Schema.Struct({
  draft: Schema.Boolean,
  prerelease: Schema.Boolean,
  tag_name: Schema.String,
  assets: Schema.Array(Schema.Struct({ name: Schema.String, browser_download_url: Schema.optionalKey(Schema.Unknown),
    state: Schema.optionalKey(Schema.Unknown), digest: Schema.optionalKey(Schema.Unknown), size: Schema.optionalKey(Schema.Unknown) })),
});

class ReleaseCheckError extends Schema.TaggedError<ReleaseCheckError>()('ReleaseCheckError', {
  reason: Schema.String,
}) {}

const fetchReleases = (path: string) => Effect.tryPromise({
  try: async (signal) => {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases${path}`, {
      headers: { Accept: 'application/vnd.github+json' }, signal,
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
    const body: unknown = await response.json();
    return body;
  },
  catch: (cause) => new ReleaseCheckError({ reason: String(cause) }),
});

export const checkForAppUpdate = Effect.fnUntraced(function*(installed: string, channel: ReleaseChannel) {
  const current = parseVersion(installed);
  if (!current) return yield* new ReleaseCheckError({ reason: 'Invalid installed version' });

  const releases = channel === 'stable'
    ? [yield* Schema.decodeUnknownEffect(releaseWithAssets)(yield* fetchReleases('/latest'))]
    : yield* Schema.decodeUnknownEffect(Schema.Array(releaseWithAssets))(yield* fetchReleases('?per_page=100'));
  const candidates = releases.flatMap((release) => {
    if (release.draft || release.prerelease !== (channel === 'beta')) return [];
    const version = release.tag_name.slice(1);
    const parsed = release.tag_name.startsWith('v') ? parseVersion(version) : null;
    if (!parsed || (parsed.iteration > 0) !== release.prerelease) return [];
    if (channel === 'beta') {
      const order = compareVersions(parsed.core, current.core);
      if (order < 0 || (order === 0 && parsed.iteration <= current.iteration)) return [];
      // The first two NSH previews predate paired builds and have lower Android version codes.
      if (parsed.series === '1.5.0' && parsed.iteration < 3) return [];
    } else {
      const order = compareVersions(parsed.core, current.core);
      if (order < 0 || (order === 0 && current.iteration === 0)) return [];
    }
    return [{ release, version, core: parsed.core, iteration: parsed.iteration }];
  });
  const candidate = candidates.sort((a, b) => compareVersions(b.core, a.core) || b.iteration - a.iteration)[0];
  if (!candidate) return null;
  const { release, version } = candidate;
  const tag = release.tag_name;
  const apk = yield* Schema.decodeUnknownEffect(apkMetadata)(release.assets.find((asset) => asset.name === apkName));
  if (apk.browser_download_url !== `https://github.com/${repository}/releases/download/${tag}/${apkName}`) {
    return yield* new ReleaseCheckError({ reason: 'Unexpected release APK address' });
  }
  return { tag, version, digest: apk.digest.slice('sha256:'.length), size: apk.size } satisfies AppUpdate;
}, Effect.retry({ times: 1, schedule: Schedule.spaced(1500), while: (error) => error instanceof ReleaseCheckError && !error.reason.includes('HTTP 4') }), Effect.timeout(requestTimeoutMs));
