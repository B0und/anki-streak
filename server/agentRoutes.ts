// @effect-diagnostics unstableApiUsage:off -- Uses the same pinned HttpRouter as the account API.
import { createHash } from 'node:crypto';
import { Effect, Layer, Schema } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import type { Kysely } from 'kysely';

import { makeAgentOAuth } from './agentOAuth';
import { makeTransfers } from './agentTransfers';
import { makeAgentRelay } from './agentRelay';
import type { FriendsAuthError } from './friendsAuth';
import { serveMcp } from './mcp';

const loginId = (token: string) => createHash('sha256').update(token).digest('hex');
const connected = Schema.fromJsonString(Schema.Struct({ sessionId: Schema.String }));

export async function makeAgentRoutes(
  origin: string,
  db: Kysely<unknown>,
  account: (token: string) => Effect.Effect<{ readonly id: string } | null, FriendsAuthError>,
) {
  const oauth = await makeAgentOAuth(db, origin, (id) => relay.revoke(id));
  const transfers = makeTransfers();
  const relay = makeAgentRelay({ onClose: oauth.unpair, origin, transfers });

  const handle = Effect.fnUntraced(function*(incoming: HttpServerRequest.HttpServerRequest) {
    const request = yield* HttpServerRequest.toWeb(incoming);
    const path = new URL(request.url).pathname;
    if (path === '/mcp') {
      const source = request.headers.get('origin');
      if (source && source !== origin) return new Response(null, { status: 403 });
      const grant = yield* Effect.tryPromise(() => oauth.authenticate(request));
      if (!grant) {
        return new Response(null, { status: 401, headers: {
          'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        } });
      }
      return yield* Effect.tryPromise(() => serveMcp(request, (name, args) => {
        const scope = ['update_widget_settings', 'create_character', 'begin_character_upload'].includes(name) ? 'widget:write' : 'widget:read';
        if (name !== 'get_connection_status' && !grant.scope.split(' ').includes(scope)) {
          return Promise.resolve({ status: 'insufficient_scope' });
        }
        return relay.tool(grant, name, args);
      }));
    }
    if (!path.startsWith('/v1/agent/')) return yield* Effect.tryPromise(() => oauth.handle(request));

    const token = /^Bearer (\S+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) return new Response(null, { status: 401 });
    const user = yield* account(token);
    const login = loginId(token);
    if (!user) {
      relay.disconnect(login);
      return new Response(null, { status: 401 });
    }
    const response = yield* Effect.tryPromise(() => relay.phone(request, user.id, login));
    if (path !== '/v1/agent/connect' || !response.ok) return response;
    const body = yield* Effect.tryPromise(() => response.text());
    const session = yield* Schema.decodeUnknownEffect(connected)(body);
    return Response.json({ ...session, code: oauth.pair(user.id, session.sessionId) });
  });
  const route = (incoming: HttpServerRequest.HttpServerRequest) => handle(incoming).pipe(
    Effect.map(HttpServerResponse.fromWeb),
    Effect.catch(() => Effect.succeed(HttpServerResponse.empty({ status: 500 }))),
  );
  return {
    routes: Layer.mergeAll(
      HttpRouter.add('*', '/mcp', route),
      HttpRouter.add('*', '/v1/agent/*', route),
      HttpRouter.add('*', '/oauth/*', route),
      HttpRouter.add('*', '/.well-known/*', route),
    ),
    disconnect(token: string, id: string) {
      relay.disconnect(loginId(token));
      return Effect.tryPromise(() => oauth.disconnect(id));
    },
    transfer: transfers.handle,
    close: () => { relay.dispose(); transfers.dispose(); },
  };
}
