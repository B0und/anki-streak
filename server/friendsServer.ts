// @effect-diagnostics unstableApiUsage:off -- The server integration uses the pinned Effect HttpApi handlers and middleware.
import { Context, Effect, Layer, ManagedRuntime, Option, Redacted } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder, HttpApiError } from 'effect/http-api';

import { AccountSession, CurrentAccount, FriendsApi, RateLimited } from './friendsApi';
import { FriendsAuth, type FriendsAuthError, makeFriendsAuthLayer } from './friendsAuth';
import { makeFriendsDatabaseLayer } from './friendsDatabase';
import { type FriendsStoreError, makeFriendsRepositoryLayer } from './friendsStore';
import type {
  AccountDeletionConflict, InvalidCredentials, InvalidReport, InviteConflict, InviteNotFound, ProfileRequired,
  RateLimitExceeded,
} from './friendsWorkflows';
import { FriendsWorkflows, makeFriendsWorkflowsLayer } from './friendsWorkflows';

type ServerConfig = { databasePath: string; url: string; secret: string; googleClientId: string; googleClientSecret: string };

const noStore = HttpRouter.middleware(
  (request) => Effect.map(request, HttpServerResponse.setHeader('cache-control', 'no-store')),
  { global: true },
);

const internalServerError = () => Effect.fail(new HttpApiError.InternalServerError());

function mapStoreErrors<A, R>(effect: Effect.Effect<A, FriendsStoreError, R>) {
  return effect.pipe(Effect.catch(internalServerError));
}

function mapAuthErrors<A, R>(effect: Effect.Effect<A, FriendsAuthError, R>) {
  return effect.pipe(Effect.catch(internalServerError));
}

function mapChallengeErrors<A, R>(effect: Effect.Effect<A, RateLimitExceeded | FriendsStoreError, R>) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTag('RateLimitExceeded', () => Effect.fail(new RateLimited())),
  );
}

function mapSignInErrors<A, R>(
  effect: Effect.Effect<A, InvalidCredentials | FriendsStoreError | FriendsAuthError, R>,
) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTag('FriendsAuthError', internalServerError),
    Effect.catchTag('InvalidCredentials', () => Effect.fail(new HttpApiError.Unauthorized())),
  );
}

function mapReportErrors<A, R>(effect: Effect.Effect<A, InvalidReport | FriendsStoreError, R>) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTag('InvalidReport', () => Effect.fail(new HttpApiError.BadRequest())),
  );
}

function mapInviteErrors<A, R>(effect: Effect.Effect<A, RateLimitExceeded | InviteConflict | FriendsStoreError, R>) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTags({
      RateLimitExceeded: () => Effect.fail(new RateLimited()),
      InviteConflict: () => Effect.fail(new HttpApiError.Conflict()),
    }),
  );
}

function mapPreviewErrors<A, R>(effect: Effect.Effect<A, RateLimitExceeded | InviteNotFound | FriendsStoreError, R>) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTags({
      RateLimitExceeded: () => Effect.fail(new RateLimited()),
      InviteNotFound: () => Effect.fail(new HttpApiError.NotFound()),
    }),
  );
}

function mapAcceptErrors<A, R>(
  effect: Effect.Effect<A, RateLimitExceeded | InviteNotFound | ProfileRequired | FriendsStoreError, R>,
) {
  return effect.pipe(
    Effect.catchTag('FriendsStoreError', internalServerError),
    Effect.catchTags({
      RateLimitExceeded: () => Effect.fail(new RateLimited()),
      InviteNotFound: () => Effect.fail(new HttpApiError.NotFound()),
      ProfileRequired: () => Effect.fail(new HttpApiError.Conflict()),
    }),
  );
}

function mapDeleteAccountErrors<A, R>(
  effect: Effect.Effect<A, AccountDeletionConflict | FriendsAuthError, R>,
) {
  return effect.pipe(
    Effect.catchTag('FriendsAuthError', internalServerError),
    Effect.catchTag('AccountDeletionConflict', () => Effect.fail(new HttpApiError.Conflict())),
  );
}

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
    const workflows = Context.get(services, FriendsWorkflows);
    const sessions = Layer.succeed(AccountSession, {
      bearer: (next, { credential }) => Effect.gen(function*() {
        const token = Redacted.value(credential);
        const account = yield* mapAuthErrors(authService.currentAccount(token));
        if (!account) return yield* new HttpApiError.Unauthorized();
        return yield* Effect.provideService(next, CurrentAccount, { id: account.id, token });
      }),
    });
    const routeServices = Layer.merge(Layer.succeedContext(services), sessions);

    const publicHandlers = HttpApiBuilder.group(FriendsApi, 'auth', (handlers) => handlers.handleAll({
      challenge: Effect.fnUntraced(function*() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        return yield* mapChallengeErrors(
          workflows.challenge(Option.getOrElse(request.remoteAddress, () => 'local')),
        );
      }),
      signIn: Effect.fnUntraced(function*({ payload }) {
        return yield* mapSignInErrors(workflows.signIn(payload.nonce, payload.token));
      }),
    })).pipe(Layer.provide(routeServices));

    const friendsHandlers = HttpApiBuilder.group(FriendsApi, 'friends', (handlers) => handlers.handleAll({
      board: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        return yield* mapStoreErrors(workflows.board(id));
      }),
      profile: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* mapStoreErrors(workflows.updateProfile(id, payload));
      }),
      report: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        yield* mapReportErrors(workflows.report(id, payload));
      }),
      invite: Effect.fnUntraced(function*() {
        const { id } = yield* CurrentAccount;
        return yield* mapInviteErrors(workflows.createInvite(id));
      }),
      preview: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* mapPreviewErrors(workflows.previewInvite(id, payload.code));
      }),
      accept: Effect.fnUntraced(function*({ payload }) {
        const { id } = yield* CurrentAccount;
        return yield* mapAcceptErrors(workflows.acceptInvite(id, payload.code));
      }),
      remove: Effect.fnUntraced(function*({ params }) {
        const { id } = yield* CurrentAccount;
        return yield* mapStoreErrors(workflows.removeFriend(id, params.id));
      }),
      signOut: Effect.fnUntraced(function*() {
        const { token } = yield* CurrentAccount;
        yield* mapAuthErrors(workflows.signOut(token));
      }),
      deleteAccount: Effect.fnUntraced(function*() {
        const { token } = yield* CurrentAccount;
        yield* mapDeleteAccountErrors(workflows.deleteAccount(token));
      }),
    })).pipe(Layer.provide(routeServices));

    const routes = HttpApiBuilder.layer(FriendsApi).pipe(
      Layer.provide([publicHandlers, friendsHandlers]),
      Layer.provide(routeServices),
    );
    return { routes: Layer.merge(routes, noStore), close: () => runtime.dispose() };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
