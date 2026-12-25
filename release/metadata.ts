import { Effect, Option, Result, Schema } from 'effect';
import { ReleaseError } from './command';

export type ReleaseChannel = 'stable' | 'beta';
export type MetadataUpdater = 'nsh' | 'none';

export interface ReleaseVersion {
  major: number;
  minor: number;
  patch: number;
  beta: number | null;
  version: string;
  channel: ReleaseChannel;
}

export interface ReleaseMetadata extends ReleaseVersion {
  tag: string;
  versionCode: number;
  build: number;
  updaterUrl: string;
}

export const releaseRepo = 'B0und/anki-streak';
export const betaFeedTag = 'beta-feed';
export const stableFeedUrl = `https://github.com/${releaseRepo}/releases/latest/download/latest.json`;
export const betaFeedUrl = `https://github.com/${releaseRepo}/releases/download/${betaFeedTag}/latest.json`;

export function artifactBaseUrl(tag: string): string {
  return `https://github.com/${releaseRepo}/releases/download/${tag}`;
}

const nshUpdaterSchema = Schema.StructWithRest(
  Schema.Struct({
    url: Schema.String,
    publicKey: Schema.String,
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

export const nshMetadataSchema = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String,
    version: Schema.String,
    build: Schema.Number,
    updater: nshUpdaterSchema,
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

export const basicMetadataSchema = Schema.StructWithRest(
  Schema.Struct({
    version: Schema.String,
    build: Schema.optional(Schema.Number),
  }),
  [Schema.Record(Schema.String, Schema.Json)],
);

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta\.([1-9]\d*))?$/;
const MAX_VERSION_CODE = 2_100_000_000;
const MAX_BUILD = 4_294_967_295;
// Every version shares one 10,000-build block. Current releases place betas
// first (beta N uses N*10..N*10+9, beta 1..949 => 10..9499) and the final
// stable after them (9500..9999), so a beta's build is below the stable build
// of the same SemVer version. Earlier releases used stable 0..499 and beta
// 500+N*10..500+N*10+9; those slots stay valid when reading published feeds.
const STABLE_INTERFACE_BASE = 9500;
const STABLE_INTERFACE_SLOTS = 499;
const BETA_INTERFACE_BASE = 10;
const BETA_INTERFACE_SLOTS = 9;
const MAX_BETA = 949;
const LEGACY_STABLE_INTERFACE_SLOTS = 499;
const LEGACY_BETA_INTERFACE_BASE = 500;

function versionOption(value: string): Option.Option<ReleaseVersion> {
  const text = value.startsWith('v') ? value.slice(1) : value;
  const match = VERSION_PATTERN.exec(text);
  if (!match) return Option.none();
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const beta = match[4] === undefined ? null : Number(match[4]);
  return Option.some({
    major,
    minor,
    patch,
    beta,
    version: match[0],
    channel: beta === null ? 'stable' : 'beta',
  });
}

export const parseVersion = Effect.fnUntraced(function*(value: string) {
  const parsed = versionOption(value);
  if (Option.isNone(parsed)) return yield* new ReleaseError({ message: `Invalid release version "${value}". Use MAJOR.MINOR.PATCH or MAJOR.MINOR.PATCH-beta.N.` });
  return parsed.value;
});

function encodeVersion(parsed: ReleaseVersion): Result.Result<number, ReleaseError> {
  if (parsed.minor >= 100 || parsed.patch >= 100) {
    return Result.fail(new ReleaseError({ message: `Release ${parsed.version} supports minor and patch values below 100.` }));
  }
  const code = parsed.major * 10_000 + parsed.minor * 100 + parsed.patch;
  if (code < 1 || code > MAX_VERSION_CODE) {
    return Result.fail(new ReleaseError({ message: `Release ${parsed.version} exceeds Android's supported versionCode range.` }));
  }
  return Result.succeed(code);
}

export const versionCodeFor = Effect.fnUntraced(function*(value: string) {
  return yield* Effect.fromResult(encodeVersion(yield* parseVersion(value)));
});

// Each base release owns a 10,000-build block. Beta builds use 10..9499
// (beta N's ten slots), then the final stable and its interface-only releases
// use 9500..9999, so the final stable build is always higher than every beta
// of the same version while the next version starts in the next block.
const encodeBuild = Effect.fnUntraced(function*(parsed: ReleaseVersion, code: number, interfaceRevision: number) {
  if (!Number.isInteger(interfaceRevision) || interfaceRevision < 0) {
    return yield* new ReleaseError({ message: 'Interface revision must be a non-negative integer.' });
  }
  let slot: number;
  if (parsed.channel === 'stable') {
    if (interfaceRevision > STABLE_INTERFACE_SLOTS) {
      return yield* new ReleaseError({ message: `A stable release supports at most ${STABLE_INTERFACE_SLOTS} interface revisions.` });
    }
    slot = STABLE_INTERFACE_BASE + interfaceRevision;
  } else {
    const beta = parsed.beta ?? 0;
    if (beta < 1 || beta > MAX_BETA) return yield* new ReleaseError({ message: `Beta number must be between 1 and ${MAX_BETA}.` });
    if (interfaceRevision > BETA_INTERFACE_SLOTS) {
      return yield* new ReleaseError({ message: `A beta release supports at most ${BETA_INTERFACE_SLOTS} interface revisions.` });
    }
    slot = BETA_INTERFACE_BASE * beta + interfaceRevision;
  }
  const build = code * 10_000 + slot;
  if (build > MAX_BUILD) return yield* new ReleaseError({ message: `Release ${parsed.version} exceeds NSH's maximum build number.` });
  return build;
});

export const buildForVersion = Effect.fnUntraced(function*(value: string, interfaceRevision: number = 0) {
  const parsed = yield* parseVersion(value);
  const code = yield* Effect.fromResult(encodeVersion(parsed));
  return yield* encodeBuild(parsed, code, interfaceRevision);
});

export type InterfaceBuildScheme = 'current' | 'legacy';

export function interfaceBuildScheme(value: string, build: number): InterfaceBuildScheme | null {
  if (!Number.isInteger(build)) return null;
  const parsed = Option.getOrNull(versionOption(value));
  if (!parsed) return null;
  const code = Result.getOrNull(encodeVersion(parsed));
  if (code === null) return null;
  const offset = build - code * 10_000;
  if (parsed.channel === 'stable') {
    if (offset >= STABLE_INTERFACE_BASE && offset <= STABLE_INTERFACE_BASE + STABLE_INTERFACE_SLOTS) return 'current';
    if (offset >= 0 && offset <= LEGACY_STABLE_INTERFACE_SLOTS) return 'legacy';
    return null;
  }
  const beta = parsed.beta ?? 0;
  if (beta < 1 || beta > MAX_BETA) return null;
  const base = beta * 10;
  if (offset >= base && offset <= base + BETA_INTERFACE_SLOTS) return 'current';
  const legacyBase = LEGACY_BETA_INTERFACE_BASE + base;
  if (offset >= legacyBase && offset <= legacyBase + BETA_INTERFACE_SLOTS) return 'legacy';
  return null;
}

export function interfaceRevisionForBuild(value: string, build: number): number | null {
  if (!Number.isInteger(build)) return null;
  const parsed = Option.getOrNull(versionOption(value));
  if (!parsed) return null;
  const code = Result.getOrNull(encodeVersion(parsed));
  if (code === null) return null;
  const offset = build - code * 10_000;
  const scheme = interfaceBuildScheme(value, build);
  if (scheme === 'current') {
    return parsed.channel === 'stable'
      ? offset - STABLE_INTERFACE_BASE
      : offset - (parsed.beta ?? 0) * 10;
  }
  if (scheme === 'legacy') {
    return parsed.channel === 'stable'
      ? offset
      : offset - (LEGACY_BETA_INTERFACE_BASE + (parsed.beta ?? 0) * 10);
  }
  return null;
}

// Next free current-scheme build for a version, above every occupied build.
// Returns null when the version's current interface slots are exhausted.
export function nextBuildForVersion(value: string, occupiedBuilds: readonly number[]): number | null {
  const parsed = Option.getOrNull(versionOption(value));
  if (!parsed) return null;
  const code = Result.getOrNull(encodeVersion(parsed));
  if (code === null) return null;
  const base = code * 10_000;
  const start = parsed.channel === 'stable'
    ? STABLE_INTERFACE_BASE
    : (parsed.beta ?? 0) * 10;
  const last = parsed.channel === 'stable'
    ? STABLE_INTERFACE_BASE + STABLE_INTERFACE_SLOTS
    : start + BETA_INTERFACE_SLOTS;
  if (parsed.channel === 'beta' && ((parsed.beta ?? 0) < 1 || (parsed.beta ?? 0) > MAX_BETA)) return null;
  const minimum = Math.max(base + start, ...occupiedBuilds.flatMap((build) => Number.isFinite(build) ? [build + 1] : []));
  return minimum <= base + last ? minimum : null;
}

export const releaseMetadata = Effect.fnUntraced(function*(parsed: ReleaseVersion, tagPrefix: string) {
  const versionCode = yield* Effect.fromResult(encodeVersion(parsed));
  const tag = `${tagPrefix}${parsed.version}`;
  return {
    ...parsed,
    tag,
    versionCode,
    build: yield* encodeBuild(parsed, versionCode, 0),
    updaterUrl: stableFeedUrl,
  };
});

export function compareVersions(left: ReleaseVersion, right: ReleaseVersion): number {
  return Bun.semver.order(left.version, right.version);
}

function tagVersion(tagPrefix: string, tag: string): ReleaseVersion | null {
  if (!tag.startsWith(tagPrefix)) return null;
  return versionOption(tag.slice(tagPrefix.length)).pipe(
    Option.filter((parsed) => `${tagPrefix}${parsed.version}` === tag),
    Option.getOrNull,
  );
}

export const parseTrackTag = Effect.fnUntraced(function*(tagPrefix: string, tag: string) {
  const parsed = tagVersion(tagPrefix, tag);
  if (!parsed) return yield* new ReleaseError({ message: `Tag "${tag}" is not a ${tagPrefix}<version> release tag.` });
  return parsed;
});

export function tagsForTrack(tagPrefix: string, tags: string[]): string[] {
  return tags.filter((tag) => tagVersion(tagPrefix, tag) !== null);
}

function parseTrackTags(tagPrefix: string, tags: string[]): ReleaseVersion[] {
  return tags.flatMap((tag) => {
    const parsed = tagVersion(tagPrefix, tag);
    return parsed ? [parsed] : [];
  });
}

function latestStableFrom(tags: ReleaseVersion[]): ReleaseVersion | undefined {
  return tags
    .filter((release) => release.channel === 'stable')
    .sort(compareVersions)
    .at(-1);
}

export const latestStable = Effect.fnUntraced(function*(tags: string[], tagPrefix: string = 'v') {
  const latest = latestStableFrom(parseTrackTags(tagPrefix, tags));
  if (!latest) return yield* new ReleaseError({ message: `No stable release tag was found for prefix "${tagPrefix}".` });
  return latest;
});

const bumpStable = Effect.fnUntraced(function*(latest: ReleaseVersion, target: 'major' | 'minor' | 'patch') {
  const next = target === 'major'
    ? { major: latest.major + 1, minor: 0, patch: 0 }
    : target === 'minor'
      ? { major: latest.major, minor: latest.minor + 1, patch: 0 }
      : { major: latest.major, minor: latest.minor, patch: latest.patch + 1 };
  const version = `${next.major}.${next.minor}.${next.patch}`;
  return yield* parseVersion(version);
});

export const resolveRelease = Effect.fn('Release.resolveRelease')(function*(tagPrefix: string, target: string, tags: string[]) {
  const parsedTags = parseTrackTags(tagPrefix, tags);
  const latest = latestStableFrom(parsedTags);
  const normalized = target.trim();
  let selected: ReleaseVersion;

  if (normalized === 'beta') {
    if (!latest) return yield* new ReleaseError({ message: `Beta release requires a stable release for prefix "${tagPrefix}".` });
    const target = yield* bumpStable(latest, 'patch');
    const betas = parsedTags.filter(
      (release) => release.channel === 'beta' && release.major === target.major
        && release.minor === target.minor && release.patch === target.patch,
    );
    const nextBeta = Math.max(0, ...betas.map((release) => release.beta ?? 0)) + 1;
    if (nextBeta > MAX_BETA) {
      return yield* new ReleaseError({ message: `No beta number remains for ${target.version}; release a stable version first.` });
    }
    selected = yield* parseVersion(`${target.version}-beta.${nextBeta}`);
  } else if (normalized === 'major' || normalized === 'minor' || normalized === 'patch') {
    if (!latest) return yield* new ReleaseError({ message: `Version bump "${normalized}" requires a stable release for prefix "${tagPrefix}".` });
    selected = yield* bumpStable(latest, normalized);
  } else {
    const versionText = normalized.startsWith(tagPrefix) ? normalized.slice(tagPrefix.length) : normalized;
    const parsed = yield* parseVersion(versionText);
    if (parsed.channel === 'beta') {
      if (!latest) return yield* new ReleaseError({ message: `Beta ${parsed.version} requires a stable release for prefix "${tagPrefix}".` });
      const target = yield* bumpStable(latest, 'patch');
      if (parsed.major !== target.major || parsed.minor !== target.minor || parsed.patch !== target.patch) {
        return yield* new ReleaseError({
          message: `Beta ${parsed.version} must target the next patch after stable ${latest.version}: ${target.version}.`,
        });
      }
      if ((parsed.beta ?? 0) > MAX_BETA) {
        return yield* new ReleaseError({ message: `Beta number must be ${MAX_BETA} or lower.` });
      }
      const previousBeta = Math.max(0, ...parsedTags
        .filter((release) => release.channel === 'beta' && release.major === parsed.major
          && release.minor === parsed.minor && release.patch === parsed.patch)
        .map((release) => release.beta ?? 0));
      if ((parsed.beta ?? 1) <= previousBeta) {
        return yield* new ReleaseError({ message: `Beta ${parsed.version} must be newer than the latest beta for ${target.version}.` });
      }
    } else if (latest && compareVersions(parsed, latest) <= 0) {
      return yield* new ReleaseError({ message: `Stable ${parsed.version} must be newer than the latest stable release ${latest.version}.` });
    }
    selected = parsed;
  }

  const metadata = yield* releaseMetadata(selected, tagPrefix);
  if (tags.includes(metadata.tag)) {
    return yield* new ReleaseError({ message: `Release ${selected.version} already has a tag.` });
  }
  return metadata;
});

export const validateReleaseTag = Effect.fnUntraced(function*(
  tagPrefix: string,
  tag: string,
  existingTags: string[],
) {
  const parsed = yield* parseTrackTag(tagPrefix, tag);
  const metadata = yield* resolveRelease(tagPrefix, parsed.version, existingTags);
  if (metadata.tag !== tag) return yield* new ReleaseError({ message: `Release tag ${tag} does not match ${metadata.tag}.` });
  return metadata;
});

const mutableMetadataObject = Effect.fnUntraced(function*(value: unknown, message: string) {
  const decoded = yield* Schema.decodeUnknownEffect(Schema.MutableJson)(value).pipe(
    Effect.mapError(() => new ReleaseError({ message })),
  );
  if (decoded === null || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return yield* new ReleaseError({ message });
  }
  return decoded;
});

function replaceVersion(text: string, metadata: ReleaseMetadata): string {
  return text.replace(/("version"\s*:\s*")[^"]*(")/, (_match, before: string, after: string) =>
    `${before}${metadata.version}${after}`);
}

function replaceBuild(text: string, metadata: ReleaseMetadata): string {
  return text.replace(/("build"\s*:\s*)\d+/, (_match, before: string) => `${before}${metadata.build}`);
}

function replaceUpdaterUrl(text: string, metadata: ReleaseMetadata): string {
  return text.replace(/("url"\s*:\s*")[^"]*(")/, (_match, before: string, after: string) =>
    `${before}${metadata.updaterUrl}${after}`);
}

export const updatedMetadataText = Effect.fn('Release.updatedMetadataText')(function*(
  text: string,
  metadata: ReleaseMetadata,
  updater: MetadataUpdater = 'nsh',
  applicationId?: string,
) {
  if (updater === 'nsh') {
    const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(nshMetadataSchema))(text);
    if (Option.isNone(decoded)) return yield* new ReleaseError({ message: 'Release metadata must be a valid NSH metadata object.' });
    const source = decoded.value;
    if (applicationId && source.id !== applicationId) {
      return yield* new ReleaseError({ message: `Release metadata id "${source.id}" does not match track applicationId "${applicationId}".` });
    }
    const next = yield* mutableMetadataObject(source, 'Release metadata must be a JSON object.');
    next.version = metadata.version;
    next.build = metadata.build;
    const nextUpdater = yield* mutableMetadataObject(source.updater, 'Release metadata updater must be a JSON object.');
    nextUpdater.url = metadata.updaterUrl;
    next.updater = nextUpdater;
    let result = replaceUpdaterUrl(replaceBuild(replaceVersion(text, metadata), metadata), metadata);
    const parsed = Schema.decodeUnknownOption(Schema.fromJsonString(nshMetadataSchema))(result);
    if (
      Option.isNone(parsed)
      || parsed.value.version !== metadata.version
      || parsed.value.build !== metadata.build
      || parsed.value.updater.url !== metadata.updaterUrl
    ) {
      result = JSON.stringify(next, null, 2);
    }
    return result.endsWith('\n') ? result : `${result}\n`;
  }

  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(basicMetadataSchema))(text);
  if (Option.isNone(decoded)) return yield* new ReleaseError({ message: 'Release metadata must be a JSON object with a version.' });
  const source = decoded.value;
  const updatesBuild = source.build !== undefined;
  const next = yield* mutableMetadataObject(source, 'Release metadata must be a JSON object.');
  next.version = metadata.version;
  if (updatesBuild) next.build = metadata.build;
  let result = replaceVersion(text, metadata);
  if (updatesBuild) result = replaceBuild(result, metadata);
  const parsed = Schema.decodeUnknownOption(Schema.fromJsonString(basicMetadataSchema))(result);
  if (
    Option.isNone(parsed)
    || parsed.value.version !== metadata.version
    || (updatesBuild && parsed.value.build !== metadata.build)
  ) {
    result = JSON.stringify(next, null, 2);
  }
  return result.endsWith('\n') ? result : `${result}\n`;
});
