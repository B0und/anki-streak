// @effect-diagnostics unstableApiUsage:off -- The server integration uses the pinned Effect HttpApi handlers and middleware.
import { Database } from '@tursodatabase/database/compat';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins';
import { DateTime, Effect, Layer, Option, Redacted } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder, HttpApiError } from 'effect/http-api';
import { Kysely, SqliteDialect } from 'kysely';

import { AccountSession, CurrentAccount, FriendsApi, RateLimited } from './friendsApi';
import { makeFriendsStore } from './friendsStore';

type ServerConfig = { databasePath: string; url: string; secret: string; googleClientId: string; googleClientSecret: string };
const currentTime = Effect.map(DateTime.now, DateTime.toEpochMillis);
const noStore = HttpRouter.middleware(
  (request) => Effect.map(request, HttpServerResponse.setHeader('cache-control', 'no-store')),
  { global: true },
);

function operation<T>(run: () => T | Promise<T>) {
  return Effect.tryPromise({
    try: async () => run(),
    catch: () => new HttpApiError.InternalServerError(),
  });
}

function permit(limit: number) {
  const calls = new Map<string, number>();
  let windowEnd = 0;
  return (key: string, now: number) => {
    if (now >= windowEnd) {
      windowEnd = now + 60_000;
      calls.clear();
    }
    const count = calls.get(key) ?? 0;
    if (count >= limit) return false;
    calls.set(key, count + 1);
    return true;
  };
}

function sessionHeaders(token: string) {
  return new Headers({ authorization: `Bearer ${token}` });
}

export async function makeFriendsServer(config: ServerConfig) {
  const db = new Kysely({ dialect: new SqliteDialect({ database: new Database(config.databasePath) }) });
  const authOptions = {
    database: { db, type: 'sqlite', transaction: true },
    baseURL: config.url,
    secret: config.secret,
    plugins: [bearer({ requireSignature: true })],
    socialProviders: { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } },
    user: { deleteUser: { enabled: true } },
  } satisfies BetterAuthOptions;
  const auth = betterAuth(authOptions);
  try {
    const migrations = await getMigrations(authOptions);
    await migrations.runMigrations();
    const store = await makeFriendsStore(db);
    const allowChallenge = permit(30);
    const allowInvite = permit(30);

    const sessions = Layer.succeed(AccountSession, {
      bearer: (next, { credential }) => Effect.gen(function*() {
        const token = Redacted.value(credential);
        const session = yield* operation(() => auth.api.getSession({ headers: sessionHeaders(token) }));
        if (!session) return yield* new HttpApiError.Unauthorized();
        return yield* Effect.provideService(next, CurrentAccount, { id: session.user.id, token });
      }),
    });

    const publicHandlers = HttpApiBuilder.group(FriendsApi, 'auth', (handlers) => handlers.handleAll({
      challenge: Effect.fnUntraced(function*() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const now = yield* currentTime;
        if (!allowChallenge(Option.getOrElse(request.remoteAddress, () => 'local'), now)) {
          return yield* new RateLimited();
        }
        const nonce = yield* operation(() => store.issueNonce(now));
        return { nonce, webClientId: config.googleClientId };
      }),
      signIn: Effect.fnUntraced(function*({ payload }) {
        const now = yield* currentTime;
        const consumed = yield* operation(() => store.consumeNonce(payload.nonce, now));
        if (!consumed) return yield* new HttpApiError.Unauthorized();
        const response = yield* operation(() => auth.api.signInSocial({
          body: { provider: 'google', idToken: { token: payload.token, nonce: payload.nonce } },
          asResponse: true,
        }));
        const token = response.ok ? response.headers.get('set-auth-token') : null;
        if (!token) return yield* new HttpApiError.Unauthorized();
        return { token };
      }),
    }));

    const friendsHandlers = HttpApiBuilder.group(FriendsApi, 'friends', (handlers) => handlers.handleAll({
      board: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        return yield* operation(() => store.board(id, now));
      }),
      profile: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        return yield* operation(async () => {
          await store.profile(id, payload.name, payload.sharing);
          return store.board(id, now);
        });
      }),
      report: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        if (payload.observedAt > now + 5 * 60_000) return yield* new HttpApiError.BadRequest();
        yield* operation(() => store.report(id, payload));
      }),
      invite: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        if (!allowInvite(id, now)) return yield* new RateLimited();
        const invite = yield* operation(() => store.invite(id, now));
        if (!invite) return yield* new HttpApiError.Conflict();
        return invite;
      }),
      preview: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        if (!allowInvite(id, now)) return yield* new RateLimited();
        const invite = yield* operation(() => store.preview(id, payload.code, now));
        if (!invite) return yield* new HttpApiError.NotFound();
        return invite;
      }),
      accept: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        if (!allowInvite(id, now)) return yield* new RateLimited();
        const status = yield* operation(() => store.accept(id, payload.code, now));
        if (status === 'profileRequired') return yield* new HttpApiError.Conflict();
        if (status === 'invalid') return yield* new HttpApiError.NotFound();
        return yield* operation(() => store.board(id, now));
      }),
      remove: Effect.fnUntraced(function*({ params }) {
        const { id } = yield* CurrentAccount;
        const now = yield* currentTime;
        return yield* operation(async () => {
          await store.remove(id, params.id);
          return store.board(id, now);
        });
      }),
      signOut: Effect.fnUntraced(function*() {
        const { token } = yield* CurrentAccount;
        yield* operation(() => auth.api.signOut({ headers: sessionHeaders(token) }));
      }),
      deleteAccount: Effect.fnUntraced(function*() {
        const { token } = yield* CurrentAccount;
        const response = yield* operation(() => auth.api.deleteUser({
          headers: sessionHeaders(token), body: {}, asResponse: true,
        }));
        if (!response.ok) return yield* new HttpApiError.Conflict();
      }),
    }));

    const routes = HttpApiBuilder.layer(FriendsApi).pipe(
      Layer.provide([publicHandlers, friendsHandlers]),
      Layer.provide(sessions),
    );
    return { routes: Layer.merge(routes, noStore), close: () => db.destroy() };
  } catch (error) {
    await db.destroy();
    throw error;
  }
}
