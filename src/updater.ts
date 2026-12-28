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

export const permissionRequired = (error: UpdaterFailure) =>
  error.code === 'ERR_NSH_UPDATE_PERMISSION_REQUIRED';

export const cancelled = (error: UpdaterFailure) =>
  error.code === 'ABORT_ERR' || error.name === 'AbortError';
