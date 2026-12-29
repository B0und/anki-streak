// Better Auth is the issuer and verifier for existing Google and MCP grants.
import type { Database } from 'bun:sqlite';
import { hash } from 'node:crypto';
import { getOAuthProviderApi, oauthProvider, type OAuthOptions, type Scope } from '@better-auth/oauth-provider';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { createAuthEndpoint, isAPIError } from 'better-auth/api';
import { makeSignature } from 'better-auth/crypto';
import { getMigrations } from 'better-auth/db/migration';
import { z } from 'zod';
import type { Native } from './native';

type Call = Native['call'];
type AuthorizeRequest = { query: string; clientName: string; redirectUri: string; scope: string };
const scopes = ['widget:read', 'widget:write', 'offline_access'];
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const noStore = { 'cache-control': 'no-store', pragma: 'no-cache', 'x-content-type-options': 'nosniff' };
const registration = z.object({
  redirect_uris: z.array(z.string()).min(1).max(10), token_endpoint_auth_method: z.literal('none'),
});
const claims = z.object({
  sub: z.string(), client_id: z.string(), grant_id: z.string(), sid: z.string(), scope: z.string(),
  aud: z.union([z.string(), z.array(z.string())]), cnf: z.optional(z.unknown()),
});

function isLoopback(value: string) {
  const url = URL.parse(value);
  return url !== null && value.length <= 2048 && url.protocol === 'http:' && loopback.has(url.hostname)
    && !url.username && !url.password && !url.hash && !/[\s\p{Cc}]/u.test(value);
}

async function authorizePage(call: Call, request: Request, view: AuthorizeRequest | null, error?: 'request' | 'code' | 'decision') {
  const languages = request.headers.get('accept-language')?.slice(0, 256);
  const page = await call({ kind: 'consent', body: JSON.stringify({ ...view, languages, error }) });
  const formAction = view ? `'self' ${new URL(view.redirectUri).origin}` : "'self'";
  return new Response(page.body, {
    status: page.status,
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

export async function makeAgentOAuth(db: Database, origin: string, secret: string, call: Call) {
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
    database: db,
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
  const migrations = await getMigrations(config);
  await migrations.runMigrations();
  const auth = betterAuth(config);
  const context = await auth.$context;
  const { adapter } = context;

  async function authenticate(request: Request) {
    const payload = await auth.api.agentGrant({ headers: request.headers }).catch((error: unknown) => {
      if (isAPIError(error) && error.statusCode < 500) return null;
      throw error;
    });
    const parsed = claims.safeParse(payload);
    if (!parsed.success) return null;
    const grant = parsed.data;
    const audiences = typeof grant.aud === 'string' ? [grant.aud] : grant.aud;
    if (grant.cnf !== undefined || grant.sid !== grant.grant_id || audiences.length !== 1 || audiences[0] !== resource) return null;
    const client = await adapter.findOne<{ name: string }>({
      model: 'oauthClient', where: [{ field: 'clientId', value: grant.client_id }],
    });
    return client ? { account: grant.sub, grant: grant.grant_id, client: client.name || 'MCP client', scope: grant.scope } : null;
  }

  async function endGrant(grant: string) {
    await call({ kind: 'revoke', grant });
    const where = [{ field: 'referenceId', value: grant }];
    for (const model of ['oauthAccessToken', 'oauthRefreshToken', 'oauthConsent']) await adapter.deleteMany({ model, where });
    await adapter.delete({ model: 'session', where: [{ field: 'id', value: grant }] });
  }

  async function disconnect(account: string) {
    await call({ kind: 'disconnect', account });
    const sessions = await adapter.findMany<{ id: string }>({
      model: 'session', where: [{ field: 'userId', value: account }],
    });
    for (const session of sessions) await endGrant(session.id);
  }

  async function consent(request: Request, query: string, form?: URLSearchParams) {
    const params = new URLSearchParams(query);
    const clientId = params.get('client_id');
    const redirectUri = params.get('redirect_uri');
    if (!clientId || !redirectUri || !isLoopback(redirectUri)) return authorizePage(call, request, null, 'request');
    const client = await auth.api.getOAuthClientPublicPrelogin({
      body: { client_id: clientId, oauth_query: query },
    });
    const view = { query, clientName: client.client_name ?? 'MCP client', redirectUri, scope: params.get('scope') ?? '' };
    if (!form) return authorizePage(call, request, view);
    const decision = form.get('decision');
    if (decision === 'deny') {
      const url = new URL(redirectUri);
      url.searchParams.set('error', 'access_denied');
      url.searchParams.set('iss', origin);
      const state = params.get('state');
      if (state !== null) url.searchParams.set('state', state);
      return new Response(null, { status: 302, headers: { ...noStore, location: url.href } });
    }
    if (decision !== 'approve') return authorizePage(call, request, view, 'decision');
    const ticket = await call({ kind: 'pair', body: form.get('pairing_code') ?? '' });
    if (ticket.status !== 200) return authorizePage(call, request, view, 'code');
    const { accountId, sessionId }: { accountId: string; sessionId: string } = JSON.parse(ticket.body);
    const session = await context.internalAdapter.createSession(accountId);
    try {
      const signature = await makeSignature(session.token, context.secret);
      const cookie = context.authCookies.sessionToken.name + '=' + encodeURIComponent(session.token + '.' + signature);
      const result = await auth.api.oauth2Consent({
        headers: new Headers({ cookie }), body: { accept: true, oauth_query: query },
      });
      const previous = await adapter.findMany<{ id: string }>({
        model: 'session', where: [{ field: 'userId', value: accountId }],
        sortBy: { field: 'createdAt', direction: 'desc' }, offset: 32,
      });
      for (const old of previous) await endGrant(old.id);
      if ((await call({ kind: 'paired', session: sessionId })).status !== 204) throw new Error('Pairing ended');
      return new Response(null, { status: 302, headers: { ...noStore, location: result.url } });
    } catch (error) {
      await endGrant(session.id);
      throw error;
    }
  }

  async function handle(request: Request) {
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
      const metadata = await auth.api.getOAuthServerConfig();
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
      const response = await auth.handler(new Request(target));
      const location = response.headers.get('location');
      if (!location) return response;
      const next = new URL(location, origin);
      if (next.origin === origin && next.pathname === '/oauth/consent') return await consent(request, next.search.slice(1));
      if (isLoopback(next.href)) return response;
      return authorizePage(call, request, null, 'request');
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    const expected = path === '/oauth/register' ? 'application/json' : 'application/x-www-form-urlencoded';
    if (mediaType !== expected) return new Response(null, { status: 415 });
    const bytes = await request.bytes();
    if (bytes.byteLength > 16_384) return new Response(null, { status: 413 });
    const body = new TextDecoder().decode(bytes);
    const form = new URLSearchParams(body);
    if (path === '/oauth/authorize') {
      if (request.headers.has('origin') && request.headers.get('origin') !== origin) return new Response(null, { status: 403 });
      return await consent(request, form.get('oauth_query') ?? '', form);
    }
    if (path === '/oauth/register') {
      const decoded = registration.safeParse(JSON.parse(body));
      if (!decoded.success || !decoded.data.redirect_uris.every(isLoopback)) {
        return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: noStore });
      }
      db.run(`
        DELETE FROM oauth_client WHERE id IN (
          SELECT id FROM oauth_client AS client
          WHERE NOT EXISTS (SELECT 1 FROM oauth_consent WHERE clientId = client.clientId)
          ORDER BY createdAt DESC LIMIT -1 OFFSET 4999
        )
      `);
    }
    const token = form.get('token');
    const client = form.get('client_id');
    let grantId: string | undefined;
    if (path === '/oauth/revoke' && token && client) {
      for (const model of ['oauthAccessToken', 'oauthRefreshToken']) {
        const grant = await adapter.findOne<{ referenceId: string }>({
          model, where: [{ field: 'token', value: hash('sha256', token) }, { field: 'clientId', value: client }],
        });
        if (grant) { grantId = grant.referenceId; break; }
      }
    }
    const headers = new Headers(request.headers);
    headers.delete('cookie');
    headers.delete('content-length');
    const response = await auth.handler(new Request(target, { method: 'POST', headers, body }));
    if (response.ok && grantId) await endGrant(grantId);
    return response;
  }

  return {
    authenticate, disconnect,
    async handle(request: Request) {
      try { return await handle(request); }
      catch (cause) {
        if (cause instanceof SyntaxError) return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: noStore });
        if (isAPIError(cause) && cause.statusCode < 500) return authorizePage(call, request, null, 'request');
        throw cause;
      }
    },
  };
}
