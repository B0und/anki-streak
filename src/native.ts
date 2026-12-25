import { Effect, Schema } from 'effect';

export class NativeFailure extends Schema.TaggedError<NativeFailure>()('NativeFailure', {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {}

export const native = <A>(operation: string, invoke: () => Promise<A>) => Effect.tryPromise({
  try: () => invoke(),
  catch: (cause) => new NativeFailure({ operation, cause }),
});
