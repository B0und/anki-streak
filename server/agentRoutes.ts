// @effect-diagnostics unstableApiUsage:off -- Uses the same pinned HttpRouter as the account API.
import { createHash } from 'node:crypto';
import { Effect, Layer } from 'effect';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { FriendsDatabase } from './friendsDatabase';

import { makeAgentOAuth } from './agentOAuth';
import { AgentTransfers } from './agentTransfers';
import { makeAgentRelay } from './agentRelay';
import { FriendsAuth } from './friendsAuth';
import { serveMcp } from './mcp';

const loginId = (token: string) => createHash('sha256').update(token).digest('hex');

export const makeAgentRoutes = Effect.fn('makeAgentRoutes')(function*(origin: string) {
  const { db } = yield* FriendsDatabase;
  const { currentAccount: account } = yield* FriendsAuth;
  const oauth = yield* makeAgentOAuth(db, origin, (id) => relay.revoke(id), (sessionId) => relay.paired(sessionId));
  const transfers = yield* AgentTransfers;
  const relay = yield* makeAgentRelay({ pair: oauth.pair, onClose: oauth.unpair, origin });

  const handle = Effect.fn('Agent.handle')(function*(incoming: HttpServerRequest.HttpServerRequest) {
    const request = yield* HttpServerRequest.toWeb(incoming);
    const path = new URL(request.url).pathname;
    if (path === '/mcp') {
      const source = request.headers.get('origin');
      if (source && source !== origin) return new Response(null, { status: 403 });
      const grant = yield* oauth.authenticate(request);
      if (!grant) {
        return new Response(null, { status: 401, headers: {
          'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        } });
      }
      return yield* serveMcp(request, (name, args) => {
        const scope = ['update_widget_settings', 'create_character', 'begin_character_upload'].includes(name) ? 'widget:write' : 'widget:read';
        if (name !== 'get_connection_status' && !grant.scope.split(' ').includes(scope)) {
          return Effect.succeed({ status: 'insufficient_scope' });
        }
        return relay.tool(grant, name, args);
      });
    }
    if (!path.startsWith('/v1/agent/')) return yield* oauth.handle(request);

    const token = /^Bearer (\S+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) return new Response(null, { status: 401 });
    const user = yield* account(token);
    const login = loginId(token);
    if (!user) {
      relay.disconnect(login);
      return new Response(null, { status: 401 });
    }
    return yield* relay.phone(request, user.id, login);
  });
  const route = (incoming: HttpServerRequest.HttpServerRequest) => handle(incoming).pipe(
    Effect.map(HttpServerResponse.fromWeb),
    Effect.catch((error) => Effect.as(
      Effect.logError('Agent request failed', { reason: error._tag }),
      HttpServerResponse.empty({ status: 500 }),
    )),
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
      return oauth.disconnect(id);
    },
    transfer: transfers.handle,
  };
});
