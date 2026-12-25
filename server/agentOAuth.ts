import { hash, randomBytes } from 'node:crypto';
import { getOAuthProviderApi, oauthProvider, type OAuthOptions, type Scope } from '@better-auth/oauth-provider';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { createAuthEndpoint, isAPIError } from 'better-auth/api';
import { makeSignature } from 'better-auth/crypto';
import { getMigrations } from 'better-auth/db/migration';
import { Clock, Effect, Option, Schema } from 'effect';
import { type Kysely, sql } from 'kysely';

import { agentPolicy } from '../src/agentPolicy';
import { type AuthorizeRequest, renderConsent } from './agentConsent';

const scopes = ['widget:read', 'widget:write', 'offline_access'];
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const noStore = { 'cache-control': 'no-store', pragma: 'no-cache', 'x-content-type-options': 'nosniff' };
const MAX_PAIR_CODES = 1000;
type PairEntry = { sessionId: string; accountId: string; expiresAt: number };

const registration = Schema.fromJsonString(Schema.Struct({
  redirect_uris: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
  token_endpoint_auth_method: Schema.Literal('none'),
}));
const claims = Schema.Struct({
  sub: Schema.String,
  client_id: Schema.String,
  grant_id: Schema.String,
  sid: Schema.String,
  scope: Schema.String,
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  cnf: Schema.optional(Schema.Unknown),
});

class OAuthFailure extends Schema.TaggedError<OAuthFailure>()('OAuthFailure', { cause: Schema.Defect() }) {}
const providerCall = <A>(run: () => Promise<A>) => Effect.tryPromise({
  try: run,
  catch: (cause) => new OAuthFailure({ cause }),
});

function isLoopback(value: string) {
  const url = URL.parse(value);
  return url !== null && value.length <= 2048 && url.protocol === 'http:' && loopback.has(url.hostname)
    && !url.username && !url.password && !url.hash && !/[\s\p{Cc}]/u.test(value);
}

function authorizePage(request: AuthorizeRequest | null, error?: string) {
  const formAction = request ? `'self' ${new URL(request.redirectUri).origin}` : "'self'";
  return new Response(renderConsent(request, error), {
    status: error === undefined ? 200 : 400,
    headers: {
      ...noStore,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    },
  });
}

export const makeAgentOAuth = Effect.fn('makeAgentOAuth')(function*(
  db: Kysely<unknown>,
  origin: string,
  secret: string,
  revoke: (grantId: string) => void,
  paired: (sessionId: string) => void,
) {
  const resource = `${origin}/mcp`;
  const options = {
    schema: {
      oauthClient: { modelName: 'oauth_client' },
      oauthResource: { modelName: 'oauth_resource' },
      oauthClientResource: { modelName: 'oauth_client_resource' },
      oauthAccessToken: { modelName: 'oauth_access_token' },
      oauthRefreshToken: { modelName: 'oauth_refresh_token' },
      oauthConsent: { modelName: 'oauth_consent' },
      oauthClientAssertion: { modelName: 'oauth_client_assertion' },
    },
    scopes,
    resources: [{ identifier: resource, allowedScopes: scopes }],
    clientRegistrationDefaultResources: [resource],
    clientRegistrationAllowedResources: [resource],
    clientRegistrationDefaultScopes: scopes,
    clientRegistrationAllowedScopes: scopes,
    clientRegistrationRequirePKCE: true,
    clientRegistrationDefaultApplicationType: 'native',
    validateRedirectUri: (uri, registered) => isLoopback(uri) && registered.includes(uri),
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    allowPublicClientPrelogin: true,
    grantTypes: ['authorization_code', 'refresh_token'],
    disableJwtPlugin: true,
    advertisedMetadata: { token_endpoint_auth_methods_supported: ['none'] },
    accessTokenExpiresIn: 3600,
    refreshTokenExpiresIn: 30 * 86_400,
    codeExpiresIn: 300,
    storeTokens: { hash: (token) => hash('sha256', token) },
    loginPage: '/oauth/consent',
    consentPage: '/oauth/consent',
    postLogin: {
      page: '/oauth/consent',
      shouldRedirect: () => false,
      consentReferenceId: ({ session }) => session.id,
    },
    customAccessTokenClaims: ({ referenceId }) => ({ grant_id: referenceId }),
    clientPrivileges: () => false,
    resourcePrivileges: () => false,
  } satisfies OAuthOptions<Scope[]>;

  const config = {
    database: { db, type: 'sqlite', transaction: true },
    baseURL: origin,
    basePath: '/',
    secret,
    session: { modelName: 'agent_session', expiresIn: 30 * 86_400 },
    advanced: { cookiePrefix: 'agent' },
    plugins: [
      oauthProvider(options),
      {
        id: 'agent-grant',
        endpoints: {
          agentGrant: createAuthEndpoint('/agent-grant', {
            method: 'GET', requireHeaders: true, metadata: { SERVER_ONLY: true },
          }, (ctx) => {
            const token = /^Bearer (\S+)$/iu.exec(ctx.headers.get('authorization') ?? '')?.[1];
            if (!token) return Promise.resolve(null);
            return Promise.resolve(getOAuthProviderApi(ctx, options).requireActiveAccessToken(token));
          }),
        },
      },
    ],
  } satisfies BetterAuthOptions;
  const migrations = yield* providerCall(() => getMigrations(config));
  yield* providerCall(() => migrations.runMigrations());
  const auth = betterAuth(config);
  const context = yield* providerCall(() => auth.$context);
  const { adapter } = context;
  const pairCodes = new Map<string, PairEntry>();
  function prunePairCodes(now: number) {
    for (const [key, entry] of pairCodes) {
      if (entry.expiresAt <= now) pairCodes.delete(key);
    }
  }

  function pair(accountId: string, sessionId: string, now: number) {
    prunePairCodes(now);
    for (const [key, entry] of pairCodes) {
      if (entry.accountId === accountId) pairCodes.delete(key);
    }
    while (pairCodes.size >= MAX_PAIR_CODES) {
      const oldest = pairCodes.keys().next();
      if (oldest.done === true) break;
      pairCodes.delete(oldest.value);
    }
    const code = randomBytes(8).toString('hex').toUpperCase();
    const pairingExpiresAt = now + agentPolicy.pairingMs;
    pairCodes.set(hash('sha256', code), { sessionId, accountId, expiresAt: pairingExpiresAt });
    return { code, serverTime: now, pairingExpiresAt };
  }

  function unpair(sessionId: string | null) {
    for (const [key, entry] of pairCodes) {
      if (entry.sessionId === sessionId) pairCodes.delete(key);
    }
  }

  const authenticate = Effect.fn('OAuth.authenticate')(function*(request: Request) {
    const payload = yield* providerCall(() => auth.api.agentGrant({ headers: request.headers })).pipe(
      Effect.catchIf((e) => isAPIError(e.cause) && e.cause.statusCode < 500, () => Effect.succeed(null)),
    );
    const decoded = Schema.decodeUnknownOption(claims)(payload);
    if (Option.isNone(decoded)) return null;
    const grant = decoded.value;
    const audiences = typeof grant.aud === 'string' ? [grant.aud] : grant.aud;
    if (grant.cnf !== undefined || grant.sid !== grant.grant_id || audiences.length !== 1 || audiences[0] !== resource) {
      return null;
    }
    const client = yield* providerCall(() => adapter.findOne<{ name: string }>({
      model: 'oauthClient', where: [{ field: 'clientId', value: grant.client_id }],
    }));
    if (!client) return null;
    return { accountId: grant.sub, id: grant.grant_id, name: client.name || 'MCP client', scope: grant.scope };
  });

  const endGrant = Effect.fn('OAuth.endGrant')(function*(id: string) {
    revoke(id);
    const where = [{ field: 'referenceId', value: id }];
    for (const model of ['oauthAccessToken', 'oauthRefreshToken', 'oauthConsent']) {
      yield* providerCall(() => adapter.deleteMany({ model, where }));
    }
    yield* providerCall(() => adapter.delete({ model: 'session', where: [{ field: 'id', value: id }] }));
  });

  const disconnect = Effect.fn('OAuth.disconnect')(function*(accountId: string) {
    for (const [key, entry] of pairCodes) {
      if (entry.accountId === accountId) pairCodes.delete(key);
    }
    const sessions = yield* providerCall(() => adapter.findMany<{ id: string }>({
      model: 'session', where: [{ field: 'userId', value: accountId }],
    }));
    for (const session of sessions) yield* endGrant(session.id);
  });

  const consent = Effect.fn('OAuth.consent')(function*(query: string, form?: URLSearchParams) {
    const params = new URLSearchParams(query);
    const clientId = params.get('client_id');
    const redirectUri = params.get('redirect_uri');
    if (!clientId || !redirectUri || !isLoopback(redirectUri)) return authorizePage(null, 'Invalid authorization request.');
    const client = yield* providerCall(() => auth.api.getOAuthClientPublicPrelogin({
      body: { client_id: clientId, oauth_query: query },
    }));
    const view = { query, clientName: client.client_name ?? 'MCP client', redirectUri, scope: params.get('scope') ?? '' };
    if (!form) return authorizePage(view);
    const decision = form.get('decision');
    if (decision === 'deny') {
      const url = new URL(redirectUri);
      url.searchParams.set('error', 'access_denied');
      url.searchParams.set('iss', origin);
      const state = params.get('state');
      if (state !== null) url.searchParams.set('state', state);
      return new Response(null, { status: 302, headers: { ...noStore, location: url.href } });
    }
    if (decision !== 'approve') return authorizePage(view, 'Choose whether to approve or deny access.');
    const now = yield* Clock.currentTimeMillis;
    prunePairCodes(now);
    const code = (form.get('pairing_code') ?? '').trim().toUpperCase();
    const key = hash('sha256', code);
    const pairing = pairCodes.get(key);
    if (!pairing) return authorizePage(view, 'This code is invalid, expired or already used. Check the code in Agent mode or start a new session.');
    pairCodes.delete(key);
    const session = yield* providerCall(() => context.internalAdapter.createSession(pairing.accountId));
    return yield* Effect.gen(function*() {
      const signature = yield* providerCall(() => makeSignature(session.token, context.secret));
      const cookie = `${context.authCookies.sessionToken.name}=${encodeURIComponent(session.token + '.' + signature)}`;
      const result = yield* providerCall(() => auth.api.oauth2Consent({
        headers: new Headers({ cookie }), body: { accept: true, oauth_query: query },
      }));
      const previous = yield* providerCall(() => adapter.findMany<{ id: string }>({
        model: 'session', where: [{ field: 'userId', value: pairing.accountId }],
        sortBy: { field: 'createdAt', direction: 'desc' }, offset: 32,
      }));
      for (const old of previous) yield* endGrant(old.id);
      paired(pairing.sessionId);
      return new Response(null, { status: 302, headers: { ...noStore, location: result.url } });
    }).pipe(Effect.onError(() => endGrant(session.id).pipe(Effect.orDie)));
  });

  const handle = Effect.fn('OAuth.handle')(function*(request: Request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith('/.well-known/')) {
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
      const head = request.method === 'HEAD';
      if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') {
        const metadata = { resource, authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: scopes };
        return head ? new Response(null) : Response.json(metadata, { headers: noStore });
      }
      if (path !== '/.well-known/oauth-authorization-server' && path !== '/.well-known/oauth-authorization-server/mcp') {
        return new Response(null, { status: 404 });
      }
      const metadata = yield* providerCall(() => auth.api.getOAuthServerConfig());
      return head ? new Response(null) : Response.json({
        ...metadata,
        authorization_endpoint: origin + '/oauth/authorize',
        registration_endpoint: origin + '/oauth/register',
        token_endpoint: origin + '/oauth/token',
        revocation_endpoint: origin + '/oauth/revoke',
        introspection_endpoint: undefined,
        introspection_endpoint_auth_methods_supported: undefined,
        introspection_endpoint_auth_signing_alg_values_supported: undefined,
      }, { headers: noStore });
    }
    if (!['/oauth/authorize', '/oauth/register', '/oauth/token', '/oauth/revoke'].includes(path)) {
      return new Response(null, { status: 404 });
    }
    const target = new URL(path.replace('/oauth/', '/oauth2/'), origin);
    if (path === '/oauth/authorize' && request.method === 'GET') {
      target.search = url.search;
      if (!target.searchParams.has('resource')) target.searchParams.set('resource', resource);
      if (!target.searchParams.has('scope')) target.searchParams.set('scope', scopes.join(' '));
      const response = yield* providerCall(() => auth.handler(new Request(target)));
      const location = response.headers.get('location');
      if (!location) return response;
      const next = new URL(location, origin);
      if (next.origin === origin && next.pathname === '/oauth/consent') return yield* consent(next.search.slice(1));
      if (isLoopback(next.href)) return response;
      return authorizePage(null, 'Invalid authorization request.');
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    const expected = path === '/oauth/register' ? 'application/json' : 'application/x-www-form-urlencoded';
    if (mediaType !== expected) return new Response(null, { status: 415 });
    const bytes = yield* providerCall(() => request.bytes());
    if (bytes.byteLength > 16_384) return new Response(null, { status: 413 });
    const body = new TextDecoder().decode(bytes);
    const form = new URLSearchParams(body);
    if (path === '/oauth/authorize') {
      if (request.headers.has('origin') && request.headers.get('origin') !== origin) return new Response(null, { status: 403 });
      return yield* consent(form.get('oauth_query') ?? '', form);
    }
    if (path === '/oauth/register') {
      const decoded = Schema.decodeUnknownOption(registration)(body);
      if (Option.isNone(decoded) || !decoded.value.redirect_uris.every(isLoopback)) {
        return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: noStore });
      }
      yield* providerCall(() => sql`
        DELETE FROM oauth_client WHERE id IN (
          SELECT id FROM oauth_client AS client
          WHERE NOT EXISTS (SELECT 1 FROM oauth_consent WHERE clientId = client.clientId)
          ORDER BY createdAt DESC LIMIT -1 OFFSET 4999
        )
      `.execute(db));
    }
    const token = form.get('token');
    const client = form.get('client_id');
    let grantId: string | undefined;
    if (path === '/oauth/revoke' && token && client) {
      for (const model of ['oauthAccessToken', 'oauthRefreshToken']) {
        const grant = yield* providerCall(() => adapter.findOne<{ referenceId: string }>({
          model, where: [{ field: 'token', value: hash('sha256', token) }, { field: 'clientId', value: client }],
        }));
        if (grant) { grantId = grant.referenceId; break; }
      }
    }
    const headers = new Headers(request.headers);
    headers.delete('cookie');
    headers.delete('content-length');
    const response = yield* providerCall(() => auth.handler(new Request(target, { method: 'POST', headers, body })));
    if (response.ok && grantId) yield* endGrant(grantId);
    return response;
  }, Effect.catchTag('OAuthFailure', ({ cause }) => {
    if (isAPIError(cause) && cause.statusCode < 500) return Effect.succeed(authorizePage(null, 'Invalid or expired authorization request.'));
    return Effect.as(Effect.logError('OAuth request failed'), Response.json({ error: 'server_error' }, { status: 500 }));
  }));

  return { pair, unpair, handle, authenticate, disconnect };
});
