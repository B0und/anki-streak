// @effect-diagnostics unstableApiUsage:off -- The server integration uses the pinned Effect HttpApi handlers and middleware.
import { Context, Effect, Layer, ManagedRuntime, Option, Redacted } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder, HttpApiError } from 'effect/http-api';

import { makeAgentRoutes } from './agentRoutes';
import { AccountSession, CurrentAccount, FriendsApi, RateLimited } from './friendsApi';
import { FriendsAuth, makeFriendsAuthLayer } from './friendsAuth';
import { FriendsDatabase, makeFriendsDatabaseLayer } from './friendsDatabase';
import { makeFriendsRepositoryLayer } from './friendsStore';
import { FriendsWorkflows, makeFriendsWorkflowsLayer } from './friendsWorkflows';

type ServerConfig = { databasePath: string; url: string; secret: string; googleClientId: string; googleClientSecret: string };

const noStore = HttpRouter.middleware(
  (request) => Effect.map(request, HttpServerResponse.setHeader('cache-control', 'no-store')),
  { global: true },
);

const internal = () => new HttpApiError.InternalServerError();
const limited = () => new RateLimited();
const conflict = () => new HttpApiError.Conflict();
const missing = () => new HttpApiError.NotFound();
const inviteErrors = {
  RateLimitExceeded: limited,
  FriendsStoreError: internal,
  InviteNotFound: missing,
};

export async function makeFriendsServer(config: ServerConfig) {
  const database = makeFriendsDatabaseLayer(config.databasePath);
  const auth = makeFriendsAuthLayer(config).pipe(Layer.provideMerge(database));
  const repository = makeFriendsRepositoryLayer.pipe(Layer.provideMerge(auth));
  const workflowLayer = makeFriendsWorkflowsLayer({ googleClientId: config.googleClientId }).pipe(
    Layer.provideMerge(repository),
  );
  const runtime = ManagedRuntime.make(workflowLayer);
  try {
    const services = await runtime.context();
    const authService = Context.get(services, FriendsAuth);
    const agent = await makeAgentRoutes(config.url, Context.get(services, FriendsDatabase).db, authService.currentAccount);
    const workflows = Context.get(services, FriendsWorkflows);
    const sessions = Layer.succeed(AccountSession, {
      bearer: (next, { credential }) => Effect.gen(function*() {
        const token = Redacted.value(credential);
        const account = yield* Effect.mapError(authService.currentAccount(token), internal);
        if (!account) return yield* new HttpApiError.Unauthorized();
        return yield* Effect.provideService(next, CurrentAccount, { id: account.id, token });
      }),
    });

    const publicHandlers = HttpApiBuilder.group(FriendsApi, 'auth', (handlers) => handlers.handleAll({
      challenge: Effect.fnUntraced(function*() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        return yield* workflows.challenge(Option.getOrElse(request.remoteAddress, () => 'local')).pipe(
          Effect.mapError((e) => e._tag === 'RateLimitExceeded' ? limited() : internal()),
        );
      }),
      signIn: Effect.fnUntraced(function*({ payload }) {
        return yield* workflows.signIn(payload.nonce, payload.token).pipe(
          Effect.mapError((e) => e._tag === 'InvalidCredentials' ? new HttpApiError.Unauthorized() : internal()),
        );
      }),
    }));

    const friendsHandlers = HttpApiBuilder.group(FriendsApi, 'friends', (handlers) => handlers.handleAll({
      board: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        return yield* Effect.mapError(workflows.board(id), internal);
      }),
      profile: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* Effect.mapError(workflows.updateProfile(id, payload), internal);
      }),
      report: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        yield* workflows.report(id, payload).pipe(
          Effect.mapError((e) => e._tag === 'InvalidReport' ? new HttpApiError.BadRequest() : internal()),
        );
      }),
      invite: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        return yield* workflows.createInvite(id).pipe(
          Effect.mapError((e) => e._tag === 'InviteConflict' ? conflict() : inviteErrors[e._tag]()),
        );
      }),
      preview: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* workflows.previewInvite(id, payload.code).pipe(Effect.mapError((e) => inviteErrors[e._tag]()));
      }),
      accept: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* workflows.acceptInvite(id, payload.code).pipe(
          Effect.mapError((e) => e._tag === 'ProfileRequired' ? conflict() : inviteErrors[e._tag]()),
        );
      }),
      remove: Effect.fnUntraced(function*({ params }) {
        const { id } = yield* CurrentAccount;
        return yield* Effect.mapError(workflows.removeFriend(id, params.id), internal);
      }),
      signOut: Effect.fnUntraced(function*() {
        const { token, id } = yield* CurrentAccount;
        yield* Effect.mapError(agent.disconnect(token, id), internal);
        yield* Effect.mapError(workflows.signOut(token), internal);
      }),
      deleteAccount: Effect.fnUntraced(function*() {
        const { token, id } = yield* CurrentAccount;
        yield* Effect.mapError(agent.disconnect(token, id), internal);
        yield* workflows.deleteAccount(token).pipe(
          Effect.mapError((e) => e._tag === 'AccountDeletionConflict' ? conflict() : internal()),
        );
      }),
    }));

    const routes = HttpApiBuilder.layer(FriendsApi).pipe(
      Layer.provide([publicHandlers, friendsHandlers]),
      Layer.provide(sessions),
    );
    return { transfer: agent.transfer, routes: Layer.mergeAll(routes, agent.routes, noStore), close: () => { agent.close(); return runtime.dispose(); } };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
