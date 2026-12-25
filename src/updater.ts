import { Effect, Option, Schema } from 'effect';
import {
  checkForPackage,
  checkForUpdate,
  downloadPackage,
  downloadUpdate,
  installAndRestart,
  shellInfo,
  type UpdateProgress,
} from 'nsh/updater';

const nullableString = Schema.optional(Schema.NullOr(Schema.String));
const nonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const appUpdateSchema = Schema.Struct({
  version: Schema.String,
  notes: nullableString,
  url: Schema.String,
  canInstall: Schema.Boolean,
  shell: Schema.Boolean,
});
const packageUpdateSchema = Schema.Struct({
  version: Schema.String,
  build: nonNegativeInt,
  notes: nullableString,
  size: Schema.optional(Schema.NullOr(nonNegativeInt)),
});
const updateJobSchema = Schema.Struct({});
const failureSchema = Schema.Struct({
  code: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
});

export class UpdaterFailure extends Schema.TaggedError<UpdaterFailure>()('UpdaterFailure', {
  operation: Schema.String,
  code: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  message: Schema.String,
}) {}

function failure(operation: string, cause: unknown) {
  const decoded = Schema.decodeUnknownOption(failureSchema)(cause);
  if (Option.isSome(decoded)) {
    const { code, name, message } = decoded.value;
    return new UpdaterFailure({
      operation,
      ...(code === undefined ? null : { code }),
      ...(name === undefined ? null : { name }),
      message: message ?? String(cause),
    });
  }
  return new UpdaterFailure({ operation, message: String(cause) });
}

function run<A>(operation: string, invoke: () => Promise<A>) {
  return Effect.tryPromise({
    try: () => invoke(),
    catch: (cause) => failure(operation, cause),
  });
}

function decode<S extends Schema.ConstraintDecoder<unknown>>(operation: string, schema: S, value: unknown) {
  return Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((cause) => failure(operation, cause)),
  );
}

export function installedChannel(fallback: 'stable' | 'beta' = 'stable'): 'stable' | 'beta' {
  const version = shellInfo().version;
  if (version === undefined || version === null) return fallback;
  return version.includes('-beta.') ? 'beta' : 'stable';
}

export const checkAppUpdate = Effect.fn('Updater.check')(function*(channel: 'stable' | 'beta') {
  const result = yield* run('checkForUpdate', () =>
    checkForUpdate(channel === 'beta' ? { channel: 'beta' } : undefined),
  );
  return yield* decode('checkForUpdate', Schema.NullOr(appUpdateSchema), result);
});

export const downloadAppUpdate = Effect.fn('Updater.download')(function*(
  onProgress?: (progress: UpdateProgress) => void,
) {
  yield* Effect.tryPromise({
    try: (signal: AbortSignal) => downloadUpdate(onProgress ?? null, { signal }),
    catch: (cause) => failure('downloadUpdate', cause),
  });
});

export const installAppUpdate = Effect.fn('Updater.install')(function*() {
  yield* run('installAndRestart', () => installAndRestart());
});

export const checkPackageUpdate = Effect.fn('Updater.checkPackage')(function*() {
  const result = yield* run('checkForPackage', () => checkForPackage());
  return yield* decode('checkForPackage', Schema.NullOr(packageUpdateSchema), result);
});

export const downloadPackageUpdate = Effect.fn('Updater.downloadPackage')(function*(
  onProgress?: (progress: UpdateProgress) => void,
) {
  yield* run('downloadPackage', () => downloadPackage(onProgress ?? null));
});

export const runUpdateJob = Effect.fn('Updater.job')(function*(input: unknown) {
  yield* decode('updateJob', updateJobSchema, input);
  const update = yield* checkAppUpdate(installedChannel());
  if (update?.canInstall) yield* downloadAppUpdate();
});

export const permissionRequired = (error: UpdaterFailure) =>
  error.code === 'ERR_NSH_UPDATE_PERMISSION_REQUIRED';

export const cancelled = (error: UpdaterFailure) =>
  error.code === 'ABORT_ERR' || error.name === 'AbortError';

// NSH 0.11 reports update check failures as plain Error messages and sets
// codes only for a few states. Keep transient network failures on the short
// JobScheduler retry path; config, manifest, signature and verification
// failures wait for the periodic background job.
const retryableUpdateCodes = new Set([
  'ETIMEDOUT',
  'ERR_NSH_DOWNLOAD_NETWORK',
]);
const permanentUpdateMessage = [
  /^update (?:configuration|manifest|download|install):/,
  /^update: /,
  /^package refused:/,
  /^(?:checkForUpdate|checkForPackage|checkForExtension|downloadPackage|downloadExtension):/,
  /^no update source\b/,
  /^an update operation is already in progress$/,
  /^download cancell?ed$/,
  /the app has no update configuration\b/,
  /the app runs no extensions\b/,
  /the app trusts no extension roots\b/,
  /over 1 MiB$/,
  /redirect to non-HTTPS URL/,
  /too many redirects$/,
  /plain HTTP off the manifest's origin/,
  /the package declares no such channel/,
  /the manifest is not signed/,
  /the signature does not match/i,
  /invalid signature/i,
  /(?:certificate|SSLHandshake|SSLPeer|CertPath|trust anchor|Cleartext HTTP|hostname .* not match)/i,
  /(?:ENOSPC|EROFS|EACCES|EPERM|ENOENT|EIO|EISDIR|No space left|Read-only file system|Permission denied|not a regular file|symbolic link)/,
];
const transientUpdateMessage = [
  /download stalled/i,
  /truncated response/i,
  /empty response/i,
  /the network stack went away/i,
  /(?:unexpected end of (?:file|stream)|connection (?:reset|refused|closed|aborted|timed out)|broken pipe|network is unreachable|host is unreachable|failed to connect|unable to resolve host|no address associated with hostname|failed to lookup|lookup address|timed out|timeout|ECONNRESET|ECONNREFUSED|ECONNABORTED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket error|socket closed)/i,
];

function retryableHttpStatus(message: string) {
  const match = /\bHTTP\s+(\d{3})\b/i.exec(message);
  if (!match) return undefined;
  const status = Number(match[1]);
  return status === 408 || status === 429 || status >= 500;
}

export function retryUpdateFailure(error: UpdaterFailure): boolean {
  if (error.name === 'SchemaError') return false;
  if (error.code !== undefined) return retryableUpdateCodes.has(error.code);
  if (error.name === 'AbortError') return false;
  const message = error.message.trim();
  if (permanentUpdateMessage.some((pattern) => pattern.test(message))) return false;
  const http = retryableHttpStatus(message);
  if (http !== undefined) return http;
  if (transientUpdateMessage.some((pattern) => pattern.test(message))) return true;
  return error.operation === 'checkForUpdate' || error.operation === 'downloadUpdate';
}
