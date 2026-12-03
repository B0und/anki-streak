import { Cause, Effect, Schema } from 'effect';

type EffectFailure = { operation: string; kind: 'failure' | 'defect'; code: string };
let reporter: ((failure: EffectFailure) => void) | undefined;

export function setEffectFailureReporter(report: (failure: EffectFailure) => void) {
  reporter = report;
}

export function reportEffectFailure(operation: string, codeFor?: (error: unknown) => string | undefined) {
  return Effect.tapCause((cause) => Effect.try(() => {
    if (!reporter) return;
    for (const reason of cause.reasons) {
      if (Cause.isInterruptReason(reason)) continue;
      const error = Cause.isFailReason(reason) ? reason.error : reason.defect;
      const original = Cause.isUnknownError(error) ? error.cause : error;
      const code = codeFor?.(original)
        ?? (Cause.isTimeoutError(original) ? 'timeout' : undefined)
        ?? (Schema.isSchemaError(original) ? 'invalid-response' : undefined)
        ?? (original instanceof TypeError && original.message === 'Network request failed' ? 'network' : undefined)
        ?? 'unexpected';
      reporter({ operation, kind: Cause.isFailReason(reason) ? 'failure' : 'defect', code });
    }
  }).pipe(Effect.ignore));
}

export function runAppEffect<A, E>(operation: string, effect: Effect.Effect<A, E>, options?: { signal?: AbortSignal }) {
  return Effect.runPromise(effect.pipe(reportEffectFailure(operation)), options);
}
