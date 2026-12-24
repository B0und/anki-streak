import { type BetterAuthOptions, betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins';
import { Context, Effect, Layer, Schema } from 'effect';

import { FriendsDatabase, FriendsDatabaseError } from './friendsDatabase';

export class FriendsAuthError extends Schema.TaggedError<FriendsAuthError>()('FriendsAuthError', {
  cause: Schema.Defect(),
}) {}

export class FriendsAuth extends Context.Service<FriendsAuth, {
  currentAccount(token: string): Effect.Effect<{ readonly id: string } | null, FriendsAuthError>;
  signInWithGoogle(idToken: string, nonce: string): Effect.Effect<string | null, FriendsAuthError>;
  signOut(token: string): Effect.Effect<void, FriendsAuthError>;
  deleteAccount(token: string): Effect.Effect<boolean, FriendsAuthError>;
}>()('anki-streak/FriendsAuth') {}

function sessionHeaders(token: string) {
  return new Headers({ authorization: `Bearer ${token}` });
}

const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({
  try: run,
  catch: (cause) => new FriendsAuthError({ cause }),
});

export function makeFriendsAuthLayer(config: {
  url: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
}) {
  return Layer.effect(
    FriendsAuth,
    Effect.gen(function*() {
      const { db } = yield* FriendsDatabase;
      const authOptions = {
        database: { db, type: 'sqlite', transaction: true },
        baseURL: config.url,
        secret: config.secret,
        plugins: [bearer({ requireSignature: true })],
        socialProviders: { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } },
        user: { deleteUser: { enabled: true } },
      } satisfies BetterAuthOptions;
      const auth = yield* Effect.try({
        try: () => betterAuth(authOptions),
        catch: (cause) => new FriendsDatabaseError({ cause }),
      });
      const migrations = yield* Effect.tryPromise({
        try: () => getMigrations(authOptions),
        catch: (cause) => new FriendsDatabaseError({ cause }),
      });
      yield* Effect.tryPromise({
        try: () => migrations.runMigrations(),
        catch: (cause) => new FriendsDatabaseError({ cause }),
      });

      const currentAccount = Effect.fnUntraced(function*(token: string) {
        const session = yield* attempt(() => auth.api.getSession({ headers: sessionHeaders(token) }));
        return session ? { id: session.user.id } : null;
      });

      const signInWithGoogle = Effect.fnUntraced(function*(idToken: string, nonce: string) {
        const response = yield* attempt(() => auth.api.signInSocial({
          body: { provider: 'google', idToken: { token: idToken, nonce } },
          asResponse: true,
        }));
        return response.ok ? response.headers.get('set-auth-token') : null;
      });

      const signOut = Effect.fnUntraced(function*(token: string) {
        yield* attempt(() => auth.api.signOut({ headers: sessionHeaders(token) }));
      });

      const deleteAccount = Effect.fnUntraced(function*(token: string) {
        const response = yield* attempt(() => auth.api.deleteUser({
          headers: sessionHeaders(token), body: {}, asResponse: true,
        }));
        return response.ok;
      });

      return FriendsAuth.of({ currentAccount, signInWithGoogle, signOut, deleteAccount });
    }),
  );
}
