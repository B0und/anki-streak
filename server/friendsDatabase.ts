import { Database } from '@tursodatabase/database/compat';
import { Context, Effect, Layer, Schema } from 'effect';
import { Kysely, SqliteDialect } from 'kysely';

export class FriendsDatabaseError extends Schema.TaggedError<FriendsDatabaseError>()('FriendsDatabaseError', {
  cause: Schema.Defect(),
}) {}

export class FriendsDatabase extends Context.Service<FriendsDatabase, {
  readonly db: Kysely<unknown>;
}>()('anki-streak/FriendsDatabase') {}

export function makeFriendsDatabaseLayer(databasePath: string) {
  return Layer.effect(
    FriendsDatabase,
    Effect.gen(function*() {
      const db = yield* Effect.acquireRelease(
        Effect.try({
          try: () => new Kysely({ dialect: new SqliteDialect({ database: new Database(databasePath) }) }),
          catch: (cause) => new FriendsDatabaseError({ cause }),
        }),
        (db) => Effect.orDie(Effect.tryPromise(() => db.destroy())),
      );
      return FriendsDatabase.of({ db });
    }),
  );
}
