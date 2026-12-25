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
const STABLE_INTERFACE_SLOTS = 499;
const BETA_INTERFACE_SLOTS = 9;
const MAX_BETA = 949;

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

// Each base release owns a 10,000-build block. The first 500 slots are reserved
// for interface-only releases of stable builds, betas use a ten-slot stride so
// each beta can also carry interface-only updates, and the next version starts
// at the next block. Every generated build is therefore strictly increasing
// across stable, beta and interface-only releases.
const encodeBuild = Effect.fnUntraced(function*(parsed: ReleaseVersion, code: number, interfaceRevision: number) {
  if (!Number.isInteger(interfaceRevision) || interfaceRevision < 0) {
    return yield* new ReleaseError({ message: 'Interface revision must be a non-negative integer.' });
  }
  let slot: number;
  if (parsed.channel === 'stable') {
    if (interfaceRevision > STABLE_INTERFACE_SLOTS) {
      return yield* new ReleaseError({ message: `A stable release supports at most ${STABLE_INTERFACE_SLOTS} interface revisions.` });
    }
    slot = interfaceRevision;
  } else {
    const beta = parsed.beta ?? 0;
    if (beta > MAX_BETA) return yield* new ReleaseError({ message: `Beta number must be ${MAX_BETA} or lower.` });
    if (interfaceRevision > BETA_INTERFACE_SLOTS) {
      return yield* new ReleaseError({ message: `A beta release supports at most ${BETA_INTERFACE_SLOTS} interface revisions.` });
    }
    slot = 500 + beta * 10 + interfaceRevision;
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

export function interfaceRevisionForBuild(value: string, build: number): number | null {
  if (!Number.isInteger(build)) return null;
  const parsed = Option.getOrNull(versionOption(value));
  if (!parsed) return null;
  const code = Result.getOrNull(encodeVersion(parsed));
  if (code === null) return null;
  const base = code * 10_000;
  const offset = build - base;
  if (parsed.channel === 'stable') {
    return offset >= 0 && offset <= STABLE_INTERFACE_SLOTS ? offset : null;
  }
  const betaSlot = 500 + (parsed.beta ?? 0) * 10;
  const revision = offset - betaSlot;
  return revision >= 0 && revision <= BETA_INTERFACE_SLOTS ? revision : null;
}

export const releaseMetadata = Effect.fnUntraced(function*(parsed: ReleaseVersion, tagPrefix: string) {
  const versionCode = yield* Effect.fromResult(encodeVersion(parsed));
  const tag = `${tagPrefix}${parsed.version}`;
  return {
    ...parsed,
    tag,
    versionCode,
    build: yield* encodeBuild(parsed, versionCode, 0),
    updaterUrl: `https://github.com/B0und/anki-streak/releases/download/${tag}/latest.json`,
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
    const betas = parsedTags.filter(
      (release) => release.channel === 'beta' && release.major === latest.major
        && release.minor === latest.minor && release.patch === latest.patch,
    );
    const nextBeta = Math.max(0, ...betas.map((release) => release.beta ?? 0)) + 1;
    selected = yield* parseVersion(`${latest.version}-beta.${nextBeta}`);
  } else if (normalized === 'major' || normalized === 'minor' || normalized === 'patch') {
    if (!latest) return yield* new ReleaseError({ message: `Version bump "${normalized}" requires a stable release for prefix "${tagPrefix}".` });
    selected = yield* bumpStable(latest, normalized);
  } else {
    const versionText = normalized.startsWith(tagPrefix) ? normalized.slice(tagPrefix.length) : normalized;
    const parsed = yield* parseVersion(versionText);
    if (parsed.channel === 'beta') {
      if (!latest) return yield* new ReleaseError({ message: `Beta ${parsed.version} requires a stable release for prefix "${tagPrefix}".` });
      if (latest.version !== `${parsed.major}.${parsed.minor}.${parsed.patch}`) {
        return yield* new ReleaseError({ message: `Beta ${parsed.version} must target the latest stable release ${latest.version}.` });
      }
      const previousBeta = Math.max(0, ...parsedTags
        .filter((release) => release.channel === 'beta' && release.major === parsed.major
          && release.minor === parsed.minor && release.patch === parsed.patch)
        .map((release) => release.beta ?? 0));
      if ((parsed.beta ?? 0) <= previousBeta) {
        return yield* new ReleaseError({ message: `Beta ${parsed.version} must be newer than the latest beta for ${latest.version}.` });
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
