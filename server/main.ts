// @effect-diagnostics unstableApiUsage:off -- The Bun entry point serves the pinned Effect HttpApi routes.
import { BunHttpServer, BunRuntime } from '@effect/platform-bun';
import { Config, Effect, Layer, Redacted, Schema } from 'effect';
import { HttpRouter } from 'effect/http';

import { agentPolicy } from '../src/agentPolicy';
import { makeFriendsServer } from './friendsServer';

class InvalidLeaderboardUrl extends Schema.TaggedError<InvalidLeaderboardUrl>()('InvalidLeaderboardUrl', {
  message: Schema.String,
}) {}

const server = Effect.gen(function*() {
  const databasePath = yield* Config.String('LEADERBOARD_DB').pipe(Config.withDefault('ankistreak.db'));
  const url = yield* Config.URL('LEADERBOARD_URL');
  const secret = yield* Config.schema(Schema.Redacted(Schema.String.check(Schema.isMinLength(32))), 'BETTER_AUTH_SECRET');
  const googleClientId = yield* Config.NonEmptyString('GOOGLE_CLIENT_ID');
  const googleClientSecret = yield* Config.Redacted('GOOGLE_CLIENT_SECRET');
  const port = yield* Config.Port('PORT').pipe(Config.withDefault(3000));
  const hostname = yield* Config.String('HOST').pipe(Config.withDefault('127.0.0.1'));
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.pathname !== '/' || url.search || url.hash) {
    return yield* new InvalidLeaderboardUrl({ message: 'LEADERBOARD_URL must be an HTTPS origin or a local HTTP origin' });
  }
  const transferPort = yield* Config.Port('TRANSFER_PORT').pipe(Config.withDefault(3001));
  const { routes, transfer } = yield* Effect.acquireRelease(Effect.tryPromise(() => makeFriendsServer({
    databasePath, url: url.origin, secret: Redacted.value(secret), googleClientId,
    googleClientSecret: Redacted.value(googleClientSecret),
  })), (app) => Effect.orDie(Effect.tryPromise(app.close)));
  yield* Effect.acquireRelease(Effect.sync(() => Bun.serve({
    hostname, port: transferPort, maxRequestBodySize: agentPolicy.maxPortraitBytes, idleTimeout: 75, fetch: transfer,
  })), (listener) => Effect.promise(() => listener.stop(true)));
  return yield* Layer.launch(HttpRouter.serve(routes, { disableLogger: true }).pipe(
    Layer.provide(BunHttpServer.layer({ port, hostname, idleTimeout: 45, maxRequestBodySize: 32_768 })),
  ));
});

BunRuntime.runMain(Effect.scoped(server));
