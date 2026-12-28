import { Clock, Effect, Schema } from 'effect';
import { agentRoutes, agentSessionHeader, agentSessionId as sessionId, connectRequest } from './agentProtocol';
import { friendsRoutes } from './friendsProtocol';

/** Calls one host function with the shared `{ id, value }` shape. */
// oxlint-disable-next-line quality/no-unknown-returns -- Host replies are decoded with Effect Schema at the transport boundary.
export type Transport = (id: string, value?: object) => Promise<unknown>;

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

const requestIdPattern = String.raw`^[\w-]{8,64}$`;
const sessionIdPattern = String.raw`^[\w-]{1,128}$`;
const friendDeletePattern = String.raw`^/v1/friends/(?!(?:invite|preview|accept)$)[^/?#\s]{1,300}$`;

/** The single route policy, generated into the packaged transport.json asset read by Transport.kt. */
const routes: Readonly<Record<string, 'none' | 'session' | 'exchange'>> = {
  [`POST ${friendsRoutes.challenge}`]: 'none',
  [`POST ${friendsRoutes.signIn}`]: 'exchange',
  [`POST ${friendsRoutes.signOut}`]: 'session',
  [`DELETE ${friendsRoutes.deleteAccount}`]: 'session',
  [`PUT ${friendsRoutes.profile}`]: 'session',
  [`PUT ${friendsRoutes.report}`]: 'session',
  [`GET ${friendsRoutes.board}`]: 'session',
  [`POST ${friendsRoutes.invite}`]: 'session',
  [`POST ${friendsRoutes.preview}`]: 'session',
  [`POST ${friendsRoutes.accept}`]: 'session',
  [`POST ${agentRoutes.connect}`]: 'session',
  [`GET ${agentRoutes.next}`]: 'session',
  [`POST ${agentRoutes.result}`]: 'session',
  [`DELETE ${agentRoutes.session}`]: 'session',
};

export const transportPolicy = {
  requestIdPattern, sessionIdPattern, sessionHeader: agentSessionHeader,
  maxBodyBytes: 32 * 1024, readTimeoutMs: 12_000, pollTimeoutMs: 45_000,
  pollPath: agentRoutes.next, exchangePath: friendsRoutes.signIn,
  friendDeletePattern, friendDeleteAuth: 'session' as const, routes,
} as const;

const friendDelete = new RegExp(friendDeletePattern, 'u');

export function authFor(method: Method, path: string) {
  return routes[`${method} ${path}`]
    ?? (method === 'DELETE' && friendDelete.test(path) ? transportPolicy.friendDeleteAuth : undefined);
}

const agentPaths = new Set<string>(Object.values(agentRoutes));

const isAgentRoute = (method: Method, path: string) =>
  agentPaths.has(path) && authFor(method, path) === 'session';

let sequence = 0;
export const transportRequest = Schema.Struct({
  requestId: Schema.String.check(Schema.isPattern(new RegExp(requestIdPattern, 'u'))),
  method: Schema.Literals(['GET', 'POST', 'PUT', 'DELETE']),
  path: Schema.String,
  sessionId: Schema.optionalKey(sessionId),
  body: Schema.optionalKey(Schema.Unknown),
});

const transportReply = Schema.Struct({
  status: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 599 })),
  body: Schema.NullOr(Schema.String),
});

export type TransportReply = typeof transportReply.Type;

export class TransportFailure extends Schema.TaggedError<TransportFailure>()('TransportFailure', {
  message: Schema.String,
}) {}

class AgentRequestFailure extends Schema.TaggedError<AgentRequestFailure>()('AgentRequestFailure', {
  message: Schema.String,
}) {}

export class AgentLoginExpired extends Schema.TaggedError<AgentLoginExpired>()('AgentLoginExpired', {}) {}
export class AgentSessionConflict extends Schema.TaggedError<AgentSessionConflict>()('AgentSessionConflict', {}) {}

const cancel = (call: Transport, requestId: string) => Effect.tryPromise(() => call('abort', { requestId })).pipe(
  Effect.timeout('3 seconds'),
  Effect.catch((error) => Effect.logDebug('Transport cancellation failed', { reason: error._tag })),
);

/**
 * Sends one restricted request. Interrupting the effect aborts the native connection, so a
 * cancelled long poll never resolves into a later session.
 */
export const send = Effect.fn('Transport.send')(function*(
  call: Transport,
  input: {
    readonly method: Method;
    readonly path: string;
    readonly sessionId?: string | undefined;
    readonly body?: unknown;
  },
): Effect.fn.Return<TransportReply, TransportFailure> {
  const auth = authFor(input.method, input.path);
  if (!auth || auth === 'exchange') {
    return yield* Effect.fail(new TransportFailure({ message: `Unsupported route: ${input.method} ${input.path}` }));
  }
  const request = yield* Schema.encodeUnknownEffect(transportRequest)({
    requestId: `shell-${yield* Clock.currentTimeMillis}-${++sequence}`,
    method: input.method,
    path: input.path,
    ...(input.sessionId === undefined ? null : { sessionId: input.sessionId }),
    ...(input.body === undefined ? null : { body: input.body }),
  }).pipe(
    Effect.mapError((error) => new TransportFailure({ message: `Invalid transport request: ${error.message}` })),
  );
  return yield* Effect.tryPromise({
      try: () => call('request', request),
      catch: (cause) => new TransportFailure({ message: `Host call failed: ${String(cause)}` }),
    }).pipe(Effect.flatMap((reply) =>
      Schema.decodeUnknownEffect(transportReply)(reply).pipe(
        Effect.mapError((error) => new TransportFailure({ message: `Invalid transport reply: ${error.message}` })),
      ),
    ), Effect.onInterrupt(() => cancel(call, request.requestId)),
  );
});

/**
 * Restricted transport for Agent mode. Only the relay routes exist here; credential exchanges
 * stay in the native adapter. A 204 idle poll resolves to `null`.
 */
export function agentRequest(
  call: Transport,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  sessionIdValue: string | undefined,
  body?: unknown,
): Effect.Effect<unknown, Error> {
  return Effect.gen(function*() {
    if (!isAgentRoute(method, path)) {
      return yield* new AgentRequestFailure({ message: `Unsupported agent route: ${method} ${path}` });
    }
    if (path !== agentRoutes.connect && sessionIdValue === undefined) {
      return yield* new AgentRequestFailure({ message: 'An agent session is required' });
    }
    if (method !== 'POST' && body !== undefined) {
      return yield* new AgentRequestFailure({ message: 'Only POST requests carry a body' });
    }
    const session = sessionIdValue === undefined
      ? undefined
      : yield* Schema.decodeUnknownEffect(sessionId)(sessionIdValue);
    let reply = yield* send(call, { method, path, sessionId: session, body });
    if (path === agentRoutes.connect && reply.status === 400) {
      // Older relays reject unknown versions or image support before allocating a session.
      const legacy = yield* Schema.decodeUnknownEffect(connectRequest)(body);
      if (legacy.version !== 1) reply = yield* send(call, { method, path, body: { ...legacy, version: 1 } });
      if (reply.status === 400 && legacy.images) {
        reply = yield* send(call, { method, path, body: { version: 1, device: legacy.device } });
      }
    }
    if (path === agentRoutes.connect && reply.status === 409) return yield* new AgentSessionConflict();
    if (reply.status === 204) return null;
    if (reply.status === 401) return yield* new AgentLoginExpired();
    if (reply.status < 200 || reply.status > 299) {
      return yield* new AgentRequestFailure({ message: `Agent request failed with status ${reply.status}` });
    }
    if (reply.body === null || reply.body === '') return null;
    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(reply.body);
  });
}
