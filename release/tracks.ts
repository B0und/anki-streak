import { Effect, Option, Schema } from 'effect';
import { ReleaseError } from './command';
import {
  parseTrackTag,
  releaseMetadata,
  type ReleaseMetadata,
  type ReleaseVersion,
} from './metadata';

export type UpdaterType = 'nsh' | 'none';

export interface ReleaseTrack {
  id: string;
  applicationId: string;
  title: string;
  apk: string;
  tagPrefix: string;
  metadata: string;
  certificateSha256: string;
  githubLatest: boolean;
  updater: UpdaterType;
  checkCommand: string[];
  buildCommands: string[][];
  unsignedApk: string;
  apkSizeCheck: string | null;
  keystore: string;
  keystorePassword: string;
}

export interface ReleaseTracks {
  defaultTrack: string;
  tracks: Record<string, ReleaseTrack>;
}

export interface TaggedRelease {
  track: ReleaseTrack;
  version: ReleaseVersion;
  metadata: ReleaseMetadata;
}

const trackConfigSchema = Schema.Struct({
  applicationId: Schema.String,
  title: Schema.String,
  apk: Schema.String,
  tagPrefix: Schema.String,
  metadata: Schema.String,
  certificateSha256: Schema.String,
  githubLatest: Schema.Boolean,
  updater: Schema.Literals(['nsh', 'none']),
  checkCommand: Schema.optional(Schema.Array(Schema.String)),
  buildCommands: Schema.Array(Schema.Array(Schema.String)),
  unsignedApk: Schema.String,
  apkSizeCheck: Schema.optional(Schema.NullOr(Schema.String)),
  keystore: Schema.optional(Schema.String),
  keystorePassword: Schema.optional(Schema.String),
});

const tracksConfigSchema = Schema.Struct({
  defaultTrack: Schema.String,
  tracks: Schema.Record(Schema.String, trackConfigSchema),
});

type TracksConfig = (typeof tracksConfigSchema)['Type'];

const nonEmpty = Effect.fnUntraced(function*(value: string, context: string) {
  const trimmed = value.trim();
  if (!trimmed) return yield* new ReleaseError({ message: `${context} must be a non-empty string.` });
  return trimmed;
});

const relativePath = Effect.fnUntraced(function*(raw: string, context: string) {
  const value = yield* nonEmpty(raw, context);
  if (value.startsWith('/') || value.includes('\\') || value.split('/').includes('..')) {
    return yield* new ReleaseError({ message: `${context} must be a repository-relative path.` });
  }
  return value;
});

const fileField = Effect.fnUntraced(function*(value: string, context: string) {
  const name = yield* nonEmpty(value, context);
  if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
    return yield* new ReleaseError({ message: `${context} must be a file name.` });
  }
  return name;
});

const validateTracksConfig = Effect.fn('Release.validateTracksConfig')(function*(config: TracksConfig) {
  const defaultTrack = yield* nonEmpty(config.defaultTrack, 'release-tracks.defaultTrack');
  const tracks: Record<string, ReleaseTrack> = {};
  for (const [id, entry] of Object.entries(config.tracks)) {
    const context = `tracks.${id}`;
    if (!/^[a-z][a-z0-9-]*$/.test(id)) return yield* new ReleaseError({ message: `${context} must use a lowercase track id.` });
    const applicationId = yield* nonEmpty(entry.applicationId, `${context}.applicationId`);
    if (!/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(applicationId)) {
      return yield* new ReleaseError({ message: `${context}.applicationId is not a valid Android application ID.` });
    }
    const certificateSha256 = (yield* nonEmpty(entry.certificateSha256, `${context}.certificateSha256`)).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(certificateSha256)) {
      return yield* new ReleaseError({ message: `${context}.certificateSha256 must be a 64-character SHA-256 digest.` });
    }
    if (!entry.buildCommands.length) {
      return yield* new ReleaseError({ message: `${context}.buildCommands must be a non-empty array of commands.` });
    }
    for (const [index, command] of entry.buildCommands.entries()) {
      if (!command.length) {
        return yield* new ReleaseError({ message: `${context}.buildCommands[${index}] must be a non-empty command array.` });
      }
      for (const part of command) {
        if (!part) return yield* new ReleaseError({ message: `${context}.buildCommands[${index}] must contain non-empty strings.` });
      }
    }
    const checkCommand = entry.checkCommand ?? ['bun', 'run', 'check'];
    if (!checkCommand.length) return yield* new ReleaseError({ message: `${context}.checkCommand must be a non-empty command array.` });
    for (const part of checkCommand) {
      if (!part) return yield* new ReleaseError({ message: `${context}.checkCommand must contain non-empty strings.` });
    }
    const tagPrefix = yield* nonEmpty(entry.tagPrefix, `${context}.tagPrefix`);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(tagPrefix)) {
      return yield* new ReleaseError({ message: `${context}.tagPrefix may only contain letters, digits, dots, underscores and dashes.` });
    }
    const apk = yield* nonEmpty(entry.apk, `${context}.apk`);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/.test(apk)) {
      return yield* new ReleaseError({ message: `${context}.apk must be a plain .apk file name.` });
    }
    const metadata = yield* relativePath(entry.metadata, `${context}.metadata`);
    if (!metadata.endsWith('.json')) return yield* new ReleaseError({ message: `${context}.metadata must point to a JSON file.` });
    const apkSizeCheck = entry.apkSizeCheck === undefined || entry.apkSizeCheck === null
      ? null
      : yield* relativePath(entry.apkSizeCheck, `${context}.apkSizeCheck`);
    tracks[id] = {
      id,
      applicationId,
      title: yield* nonEmpty(entry.title, `${context}.title`),
      apk,
      tagPrefix,
      metadata,
      certificateSha256,
      githubLatest: entry.githubLatest,
      updater: entry.updater,
      checkCommand: [...checkCommand],
      buildCommands: entry.buildCommands.map((command) => [...command]),
      unsignedApk: yield* relativePath(entry.unsignedApk, `${context}.unsignedApk`),
      apkSizeCheck,
      keystore: entry.keystore === undefined
        ? 'release.p12'
        : yield* fileField(entry.keystore, `${context}.keystore`),
      keystorePassword: entry.keystorePassword === undefined
        ? 'keystore-password'
        : yield* fileField(entry.keystorePassword, `${context}.keystorePassword`),
    };
  }
  if (!tracks[defaultTrack]) return yield* new ReleaseError({ message: `Default release track "${defaultTrack}" is not defined.` });
  const ids = Object.keys(tracks);
  if (!ids.length) return yield* new ReleaseError({ message: 'Release tracks configuration must define at least one track.' });
  const latestTracks = ids.filter((id) => tracks[id]?.githubLatest);
  if (latestTracks.length > 1) {
    return yield* new ReleaseError({ message: `Only one release track may own GitHub "latest"; found: ${latestTracks.join(', ')}.` });
  }
  const seen = {
    applicationId: new Map<string, string>(),
    tagPrefix: new Map<string, string>(),
    metadata: new Map<string, string>(),
    apk: new Map<string, string>(),
    unsignedApk: new Map<string, string>(),
  };
  for (const id of ids) {
    const track = tracks[id];
    if (!track) continue;
    for (const [key, value] of [
      ['applicationId', track.applicationId],
      ['tagPrefix', track.tagPrefix],
      ['metadata', track.metadata],
      ['apk', track.apk],
      ['unsignedApk', track.unsignedApk],
    ] as const) {
      const previous = seen[key].get(value);
      if (previous) return yield* new ReleaseError({ message: `Tracks ${previous} and ${id} both use ${key} "${value}".` });
      seen[key].set(value, id);
    }
  }
  for (let left = 0; left < ids.length; left++) {
    for (let right = left + 1; right < ids.length; right++) {
      const a = tracks[ids[left] ?? ''];
      const b = tracks[ids[right] ?? ''];
      if (!a || !b) continue;
      if (a.tagPrefix.startsWith(b.tagPrefix) || b.tagPrefix.startsWith(a.tagPrefix)) {
        return yield* new ReleaseError({ message: `Tag prefixes "${a.tagPrefix}" and "${b.tagPrefix}" overlap; use distinct prefixes.` });
      }
    }
  }
  return { defaultTrack, tracks };
});

export const parseTracksConfig = Effect.fnUntraced(function*(raw: unknown) {
  const decoded = Schema.decodeUnknownOption(tracksConfigSchema)(raw);
  if (Option.isNone(decoded)) return yield* new ReleaseError({ message: 'Release tracks configuration is invalid.' });
  return yield* validateTracksConfig(decoded.value);
});

export const parseTracksConfigText = Effect.fnUntraced(function*(text: string) {
  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(tracksConfigSchema))(text);
  if (Option.isNone(decoded)) return yield* new ReleaseError({ message: 'Release tracks configuration is invalid.' });
  return yield* validateTracksConfig(decoded.value);
});

export const trackById = Effect.fnUntraced(function*(config: ReleaseTracks, id: string) {
  const track = config.tracks[id];
  if (!track) return yield* new ReleaseError({ message: `Unknown release track "${id}". Available tracks: ${Object.keys(config.tracks).join(', ')}.` });
  return track;
});

export const resolveTrackForTag = Effect.fn('Release.resolveTrackForTag')(function*(config: ReleaseTracks, tag: string) {
  const matches: TaggedRelease[] = [];
  for (const track of Object.values(config.tracks)) {
    if (!tag.startsWith(track.tagPrefix)) continue;
    const version = yield* parseTrackTag(track.tagPrefix, tag);
    const metadata = yield* releaseMetadata(version, track.tagPrefix);
    matches.push({ track, version, metadata });
  }
  if (matches.length !== 1) {
    return yield* new ReleaseError({ message: `Tag "${tag}" must match exactly one release track; matched ${matches.length}.` });
  }
  const [match] = matches;
  if (!match) return yield* new ReleaseError({ message: `Tag "${tag}" did not resolve to a release track.` });
  return match;
});
