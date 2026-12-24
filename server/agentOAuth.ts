import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Clock, Effect, Option, Schema, type Scope } from 'effect';
import { type Kysely, sql } from 'kysely';

import { agentPolicy } from '../src/agentPolicy';

const AUTH_CODE_TTL = 5 * 60_000;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const ACCESS_TOKEN_TTL = ACCESS_TOKEN_TTL_SECONDS * 1000;
const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60_000;
const CLIENT_TTL = 30 * 24 * 60 * 60_000;
const MAX_BODY_BYTES = 16_384;
const MAX_REDIRECT_URIS = 10;
const MAX_REDIRECT_URI_LENGTH = 2048;
const MAX_CLIENT_NAME_LENGTH = 120;
const MAX_STATE_LENGTH = 1024;
const MAX_PAIR_CODES = 1000;
const MAX_CLIENTS = 5000;
const MAX_GRANTS_PER_ACCOUNT = 32;
const SCOPE_READ = 'widget:read';
const SCOPE_WRITE = 'widget:write';
const SCOPES = [SCOPE_READ, SCOPE_WRITE] as const;
const DEFAULT_SCOPE = SCOPES.join(' ');
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,512}$/;

type PairEntry = { sessionId: string; accountId: string; expiresAt: number };
type ClientRow = { id: string; name: string; redirectUris: string; createdAt: number };
type CodeRow = {
  accountId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string;
};

const redirectUrisSchema = Schema.fromJsonString(Schema.Array(Schema.String));
const parameterSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Boolean, Schema.Number])),
);
const registrationSchema = Schema.fromJsonString(Schema.Struct({
  redirect_uris: Schema.Array(Schema.String),
  client_name: Schema.optional(Schema.String),
  token_endpoint_auth_method: Schema.optional(Schema.String),
  grant_types: Schema.optional(Schema.Array(Schema.String)),
  response_types: Schema.optional(Schema.Array(Schema.String)),
  scope: Schema.optional(Schema.String),
}));

type Registration = typeof registrationSchema.Type;
type ReadText = { ok: true; text: string } | { ok: false };
type Parameters = Map<string, string>;
type ApiFailure = { ok: false; response: Response };
type BodyParameters = { ok: true; params: Parameters } | ApiFailure;

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function opaqueToken() {
  return randomBytes(32).toString('base64url');
}

function safeRevoke(revoke: (grantId: string) => void, grantId: string) {
  try {
    revoke(grantId);
  } catch {
    // Revocation notification must not break the OAuth response.
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function baseHeaders(extra?: Record<string, string>) {
  return new Headers({
    'cache-control': 'no-store',
    pragma: 'no-cache',
    'x-content-type-options': 'nosniff',
    ...extra,
  });
}

function respond(body: unknown, status = 200, extra?: Record<string, string>) {
  return Response.json(body, { status, headers: baseHeaders(extra) });
}

function emptyResponse(status = 200) {
  return new Response(null, { status, headers: baseHeaders() });
}

function oauthError(error: string, description: string, status = 400) {
  return respond({ error, error_description: description }, status);
}

function methodNotAllowed(allow: string) {
  return new Response(null, { status: 405, headers: baseHeaders({ allow }) });
}

function htmlResponse(html: string, status = 200, callback?: string) {
  // Chromium checks form-action again on the redirect to the registered loopback callback.
  const formAction = callback && isLoopbackRedirectUri(callback)
    ? `'self' ${new URL(callback).origin}` : "'self'";
  return new Response(html, {
    status,
    headers: baseHeaders({
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    }),
  });
}

function page(title: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{margin:0;background:#f5f5f4;color:#1c1917;font:16px/1.5 system-ui,sans-serif}
main{max-width:32rem;margin:3rem auto;padding:1.5rem;background:#fff;border:1px solid #d6d3d1;border-radius:12px}
h1{font-size:1.3rem;margin-top:0}
label{display:block;font-weight:600;margin:1rem 0 .35rem}
input[type=text]{box-sizing:border-box;width:100%;padding:.65rem;border:1px solid #a8a29e;border-radius:8px;font:inherit}
.actions{display:flex;gap:.75rem;margin-top:1.25rem}
button{padding:.65rem 1rem;border-radius:8px;border:1px solid #57534e;background:#fff;font:inherit;cursor:pointer}
button[value=approve]{background:#1c1917;color:#fff}
.error{padding:.75rem;border-radius:8px;background:#fef2f2;color:#991b1b}
.detail{overflow-wrap:anywhere;color:#44403c}
ul{padding-left:1.25rem}
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function errorPage(message: string, status: number) {
  return htmlResponse(page('Authorization error', `
<h1>Authorization error</h1>
<p class="error">${escapeHtml(message)}</p>
`), status);
}

function hasControlOrWhitespace(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

function isLoopbackRedirectUri(value: string) {
  if (value.length === 0 || value.length > MAX_REDIRECT_URI_LENGTH) return false;
  if (hasControlOrWhitespace(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' || url.username || url.password || url.hash) return false;
  return LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
}

function canonicalScope(value: string | null | undefined) {
  if (value === null || value === undefined) return DEFAULT_SCOPE;
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return DEFAULT_SCOPE;
  const requested = new Set(parts);
  for (const part of requested) {
    if (part !== SCOPE_READ && part !== SCOPE_WRITE) return null;
  }
  return SCOPES.filter((scope) => requested.has(scope)).join(' ');
}

function scopeAllowed(requested: string, allowed: string) {
  const allowedSet = new Set(allowed.split(/\s+/).filter(Boolean));
  return requested.split(/\s+/).filter(Boolean).every((scope) => allowedSet.has(scope));
}

function scopeLabels(scope: string) {
  return scope.split(/\s+/).filter(Boolean).map((item) => {
    if (item === SCOPE_READ) return 'View widget settings and previews of saved portraits with sample statistics';
    if (item === SCOPE_WRITE) return 'Change widget appearance and import portraits';
    return item;
  });
}

function sanitizeClientName(value: string | undefined) {
  if (value === undefined) return 'MCP client';
  let cleaned = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    cleaned += code < 0x20 || code === 0x7f ? ' ' : value.charAt(index);
  }
  const trimmed = cleaned.trim().slice(0, MAX_CLIENT_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : 'MCP client';
}

function constantTimeEqual(left: string, right: string) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

class InvalidOAuthOrigin extends Schema.TaggedError<InvalidOAuthOrigin>()('InvalidOAuthOrigin', {}) {}

class OAuthStorageError extends Schema.TaggedError<OAuthStorageError>()('OAuthStorageError', {
  cause: Schema.Defect(),
}) {}

const queryDatabase = <A>(query: () => Promise<A>) => Effect.tryPromise({
  try: query,
  catch: (cause) => new OAuthStorageError({ cause }),
});

class OAuthBodyError extends Schema.TaggedError<OAuthBodyError>()('OAuthBodyError', {
  cause: Schema.Defect(),
}) {}

const readBody = <A>(read: () => Promise<A>) => Effect.tryPromise({
  try: read,
  catch: (cause) => new OAuthBodyError({ cause }),
});

const readBoundedText = Effect.fn('OAuth.readBoundedText')(function*(request: Request, limit: number): Effect.fn.Return<ReadText, OAuthBodyError, Scope.Scope> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > limit) return { ok: false };
  if (!request.body) return { ok: true, text: '' };
  const body = request.body;
  const reader = yield* Effect.acquireRelease(
    Effect.try({ try: () => body.getReader(), catch: (cause) => new OAuthBodyError({ cause }) }),
    (stream) => Effect.sync(() => stream.releaseLock()),
  );
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = yield* readBody(() => reader.read());
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      yield* readBody(() => reader.cancel());
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}, Effect.scoped);

function searchParamsToParameters(source: URLSearchParams) {
  const params: Parameters = new Map();
  for (const [key, value] of source) {
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

function parseFormBody(text: string) {
  const params: Parameters = new Map();
  for (const [key, value] of new URLSearchParams(text)) {
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

const readParameters = Effect.fn('OAuth.readParameters')(function*(request: Request): Effect.fn.Return<BodyParameters, OAuthBodyError> {
  const text = yield* readBoundedText(request, MAX_BODY_BYTES);
  if (!text.ok) return { ok: false, response: oauthError('invalid_request', 'Request body is too large.') };
  const contentType = (request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase();
  if (contentType === 'application/json') {
    const decoded = Schema.decodeUnknownOption(parameterSchema)(text.text);
    if (Option.isNone(decoded)) {
      return { ok: false, response: oauthError('invalid_request', 'Request body is not valid JSON.') };
    }
    const params: Parameters = new Map();
    for (const [key, value] of Object.entries(decoded.value)) params.set(key, String(value));
    return { ok: true, params };
  }
  if (contentType !== '' && contentType !== 'application/x-www-form-urlencoded') {
    return { ok: false, response: oauthError('invalid_request', 'Unsupported request content type.') };
  }
  return { ok: true, params: parseFormBody(text.text) };
});

function metadataResponse(request: Request, body: unknown) {
  if (request.method === 'HEAD') {
    return new Response(null, {
      headers: baseHeaders({ 'content-type': 'application/json; charset=utf-8' }),
    });
  }
  return respond(body);
}

function tokenResponse(accessToken: string, refreshToken: string, scope: string) {
  return respond({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope,
  });
}

export const makeAgentOAuth = Effect.fn('makeAgentOAuth')(function*(
  db: Kysely<unknown>,
  origin: string,
  revoke: (grantId: string) => void,
  paired: (sessionId: string) => void,
) {
  const parsedOrigin = yield* Effect.try({ try: () => new URL(origin), catch: () => new InvalidOAuthOrigin() });
  if (
    (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:')
    || parsedOrigin.username !== ''
    || parsedOrigin.password !== ''
    || parsedOrigin.search !== ''
    || parsedOrigin.hash !== ''
  ) {
    return yield* new InvalidOAuthOrigin();
  }
  const issuer = parsedOrigin.origin;
  const resource = `${issuer}/mcp`;
  const pairCodes = new Map<string, PairEntry>();

  yield* queryDatabase(() => sql`
    CREATE TABLE IF NOT EXISTS agent_oauth_client (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      redirectUris TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    )
  `.execute(db));
  yield* queryDatabase(() => sql`
    CREATE TABLE IF NOT EXISTS agent_oauth_code (
      codeHash TEXT PRIMARY KEY NOT NULL,
      accountId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      clientId TEXT NOT NULL REFERENCES agent_oauth_client(id) ON DELETE CASCADE,
      redirectUri TEXT NOT NULL,
      codeChallenge TEXT NOT NULL,
      scope TEXT NOT NULL,
      resource TEXT NOT NULL,
      expiresAt INTEGER NOT NULL
    )
  `.execute(db));
  yield* queryDatabase(() => sql`
    CREATE TABLE IF NOT EXISTS agent_oauth_grant (
      id TEXT PRIMARY KEY NOT NULL,
      accountId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      clientId TEXT NOT NULL REFERENCES agent_oauth_client(id) ON DELETE CASCADE,
      clientName TEXT NOT NULL,
      scope TEXT NOT NULL,
      accessTokenHash TEXT NOT NULL UNIQUE,
      accessExpiresAt INTEGER NOT NULL,
      refreshTokenHash TEXT NOT NULL UNIQUE,
      refreshExpiresAt INTEGER NOT NULL,
      createdAt INTEGER NOT NULL
    )
  `.execute(db));
  yield* queryDatabase(() => sql`CREATE INDEX IF NOT EXISTS agent_oauth_code_account ON agent_oauth_code(accountId)`.execute(db));
  yield* queryDatabase(() => sql`CREATE INDEX IF NOT EXISTS agent_oauth_grant_account ON agent_oauth_grant(accountId)`.execute(db));

  function notifyRevoke(grantId: string) {
    safeRevoke(revoke, grantId);
  }

  const cleanupExpired = Effect.fn('OAuth.cleanupExpired')(function*(now: number) {
    yield* queryDatabase(() => sql`DELETE FROM agent_oauth_code WHERE expiresAt <= ${now}`.execute(db));
    const { rows } = yield* queryDatabase(() => sql<{ id: string }>`
      DELETE FROM agent_oauth_grant
      WHERE accessExpiresAt <= ${now} AND refreshExpiresAt <= ${now}
      RETURNING id
    `.execute(db));
    for (const row of rows) notifyRevoke(row.id);
  });

  const cleanupClients = Effect.fn('OAuth.cleanupClients')(function*(now: number) {
    yield* queryDatabase(() => sql`
      DELETE FROM agent_oauth_client
      WHERE createdAt <= ${now - CLIENT_TTL}
        AND NOT EXISTS (SELECT 1 FROM agent_oauth_grant WHERE clientId = agent_oauth_client.id)
        AND NOT EXISTS (SELECT 1 FROM agent_oauth_code WHERE clientId = agent_oauth_client.id)
    `.execute(db));
    yield* queryDatabase(() => sql`
      DELETE FROM agent_oauth_client
      WHERE id IN (
        SELECT id FROM agent_oauth_client
        WHERE NOT EXISTS (SELECT 1 FROM agent_oauth_grant WHERE clientId = agent_oauth_client.id)
          AND NOT EXISTS (SELECT 1 FROM agent_oauth_code WHERE clientId = agent_oauth_client.id)
        ORDER BY createdAt DESC
        LIMIT -1 OFFSET ${MAX_CLIENTS}
      )
    `.execute(db));
  });

  function prunePairCodes(now: number) {
    for (const [key, entry] of pairCodes) {
      if (entry.expiresAt <= now) pairCodes.delete(key);
    }
  }

  function pair(accountId: string, sessionId: string, now: number) {
    if (typeof accountId !== 'string' || accountId.length === 0 || accountId.length > 256) {
      throw new Error('Invalid account id');
    }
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
    pairCodes.set(hash(code), { sessionId, accountId, expiresAt: pairingExpiresAt });
    return { code, serverTime: now, pairingExpiresAt };
  }

  const findClient = Effect.fn('OAuth.findClient')(function*(clientId: string): Effect.fn.Return<{ id: string; name: string; redirectUris: string[] } | null, OAuthStorageError> {
    const { rows } = yield* queryDatabase(() => sql<ClientRow>`
      SELECT id, name, redirectUris, createdAt FROM agent_oauth_client WHERE id = ${clientId}
    `.execute(db));
    const row = rows[0];
    if (row === undefined) return null;
    const decoded = Schema.decodeUnknownOption(redirectUrisSchema)(row.redirectUris);
    if (Option.isNone(decoded)) return null;
    return { id: row.id, name: row.name, redirectUris: [...decoded.value] };
  });

  type AuthorizeRequest = {
    clientId: string;
    clientName: string;
    redirectUri: string;
    state: string | null;
    codeChallenge: string;
    scope: string;
  };

  const resolveAuthorize = Effect.fn('OAuth.resolveAuthorize')(function*(params: Parameters): Effect.fn.Return<{ ok: true; value: AuthorizeRequest } | { ok: false; message: string }, OAuthStorageError> {
    const clientId = params.get('client_id');
    if (clientId === undefined || clientId.length === 0 || clientId.length > 256) {
      return { ok: false, message: 'Missing or invalid client_id.' };
    }
    const client = yield* findClient(clientId);
    if (client === null) return { ok: false, message: 'Unknown OAuth client.' };

    const redirectUri = params.get('redirect_uri');
    if (
      redirectUri === undefined
      || redirectUri.length > MAX_REDIRECT_URI_LENGTH
      || !client.redirectUris.includes(redirectUri)
    ) {
      return { ok: false, message: 'Invalid redirect_uri for this client.' };
    }
    if (params.get('response_type') !== 'code') {
      return { ok: false, message: 'Only response_type=code is supported.' };
    }
    const state = params.get('state') ?? null;
    if (state !== null && state.length > MAX_STATE_LENGTH) {
      return { ok: false, message: 'state is too long.' };
    }
    if (params.get('code_challenge_method') !== 'S256') {
      return { ok: false, message: 'PKCE with code_challenge_method=S256 is required.' };
    }
    const codeChallenge = params.get('code_challenge');
    if (codeChallenge === undefined || !PKCE_CHALLENGE.test(codeChallenge)) {
      return { ok: false, message: 'Missing or invalid PKCE code_challenge.' };
    }
    const requestedResource = params.get('resource');
    if (requestedResource !== undefined && requestedResource !== resource) {
      return { ok: false, message: 'Invalid resource.' };
    }
    const scope = canonicalScope(params.get('scope'));
    if (scope === null) return { ok: false, message: 'Unsupported scope.' };
    return {
      ok: true,
      value: {
        clientId: client.id,
        clientName: client.name,
        redirectUri,
        state,
        codeChallenge,
        scope,
      },
    };
  });

  function authorizePage(
    request: AuthorizeRequest,
    options?: { error?: string; status?: number },
  ) {
    const labels = scopeLabels(request.scope)
      .map((label, index) => `<li>${escapeHtml(label)} (${escapeHtml(request.scope.split(/\s+/)[index] ?? '')})</li>`)
      .join('');
    const errorBlock = options?.error === undefined
      ? ''
      : `<p class="error" role="alert">${escapeHtml(options.error)}</p>`;
    const stateInput = request.state === null
      ? ''
      : `<input type="hidden" name="state" value="${escapeHtml(request.state)}">`;
    return htmlResponse(page('Authorize Agent access', `
<h1>Authorize Agent access</h1>
${errorBlock}
<p><strong>${escapeHtml(request.clientName)}</strong> wants to connect to your Anki Streak account.</p>
<p class="detail">After approval, your browser will return to <span>${escapeHtml(request.redirectUri)}</span>.</p>
<p>Requested access</p>
<ul>${labels}</ul>
<p>Open <strong>Anki Streak → Settings → Agent mode</strong> on your phone. Enter the one-time code here within five minutes. Never paste it into a chat.</p>
<p>You’ll approve this client on your phone before it can read or change your widget. Close the app to end the session.</p>
<form method="post" action="/oauth/authorize">
<input type="hidden" name="client_id" value="${escapeHtml(request.clientId)}">
<input type="hidden" name="redirect_uri" value="${escapeHtml(request.redirectUri)}">
<input type="hidden" name="response_type" value="code">
<input type="hidden" name="code_challenge" value="${escapeHtml(request.codeChallenge)}">
<input type="hidden" name="code_challenge_method" value="S256">
<input type="hidden" name="scope" value="${escapeHtml(request.scope)}">
<input type="hidden" name="resource" value="${escapeHtml(resource)}">
${stateInput}
<label for="pairing_code">Pairing code from Agent mode</label>
<input id="pairing_code" name="pairing_code" type="text" inputmode="text" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" maxlength="256">
<div class="actions">
<button type="submit" name="decision" value="approve">Approve access</button>
<button type="submit" name="decision" value="deny">Deny</button>
</div>
</form>
`), options?.status ?? 200, request.redirectUri);
  }

  function authorizationRedirect(
    request: AuthorizeRequest,
    parameters: Record<string, string>,
  ) {
    const target = new URL(request.redirectUri);
    for (const [key, value] of Object.entries(parameters)) target.searchParams.set(key, value);
    target.searchParams.set('iss', issuer);
    return new Response(null, {
      status: 302,
      headers: baseHeaders({ location: target.toString() }),
    });
  }

  const handleAuthorize = Effect.fn('OAuth.handleAuthorize')(function*(request: Request, url: URL) {
    const query = searchParamsToParameters(url.searchParams);
    if (request.method === 'GET') {
      const resolved = yield* resolveAuthorize(query);
      if (!resolved.ok) return errorPage(resolved.message, 400);
      return authorizePage(resolved.value);
    }

    const body = yield* readParameters(request);
    if (!body.ok) return errorPage('Invalid authorization request.', 400);
    const params: Parameters = new Map(query);
    for (const [key, value] of body.params) params.set(key, value);
    const resolved = yield* resolveAuthorize(params);
    if (!resolved.ok) return errorPage(resolved.message, 400);
    const auth = resolved.value;

    const decision = params.get('decision');
    const denied = decision === 'deny';
    const pairingCode = (params.get('pairing_code') ?? '').trim();
    const approved = decision === 'approve';
    if (!denied && !approved) {
      return authorizePage(auth, { error: 'Choose whether to approve or deny access.', status: 400 });
    }
    if (denied) {
      return authorizationRedirect(auth, {
        error: 'access_denied',
        error_description: 'The user denied the authorization request.',
        ...(auth.state === null ? null : { state: auth.state }),
      });
    }

    if (pairingCode.length === 0 || pairingCode.length > 256) {
      return authorizePage(auth, { error: 'Enter the pairing code shown in Agent mode on your phone.', status: 400 });
    }
    const now = yield* Clock.currentTimeMillis;
    const codeHash = hash(pairingCode.toUpperCase());
    const pairing = pairCodes.get(codeHash);
    prunePairCodes(now);
    if (pairing === undefined) {
      return authorizePage(auth, { error: 'This code is invalid, expired or already used. Check the code in Agent mode or start a new session.', status: 400 });
    }
    pairCodes.delete(codeHash);
    if (pairing.expiresAt <= now) {
      return authorizePage(auth, { error: 'The pairing code expired. Start Agent mode again on your phone.', status: 400 });
    }

    paired(pairing.sessionId);
    const authCode = opaqueToken();
    yield* cleanupExpired(now);
    yield* queryDatabase(() => sql`
      INSERT INTO agent_oauth_code (
        codeHash, accountId, clientId, redirectUri, codeChallenge, scope, resource, expiresAt
      ) VALUES (
        ${hash(authCode)}, ${pairing.accountId}, ${auth.clientId}, ${auth.redirectUri},
        ${auth.codeChallenge}, ${auth.scope}, ${resource}, ${now + AUTH_CODE_TTL}
      )
    `.execute(db));
    return authorizationRedirect(auth, {
      code: authCode,
      ...(auth.state === null ? null : { state: auth.state }),
    });
  });

  const handleRegister = Effect.fn('OAuth.handleRegister')(function*(request: Request) {
    const text = yield* readBoundedText(request, MAX_BODY_BYTES);
    if (!text.ok) return oauthError('invalid_client_metadata', 'Registration body is too large.');
    const decoded = Schema.decodeUnknownOption(registrationSchema, { onExcessProperty: 'ignore' })(text.text);
    if (Option.isNone(decoded)) {
      return oauthError('invalid_client_metadata', 'Registration metadata must be a valid JSON object.');
    }
    const metadata: Registration = decoded.value;
    if (metadata.token_endpoint_auth_method !== undefined && metadata.token_endpoint_auth_method !== 'none') {
      return oauthError('invalid_client_metadata', 'Only public clients with token_endpoint_auth_method=none are supported.');
    }
    const supportedGrants = ['authorization_code', 'refresh_token'] as const;
    const requestedGrants = metadata.grant_types ?? [...supportedGrants];
    if (
      requestedGrants.length === 0
      || requestedGrants.some((grant) => grant !== 'authorization_code' && grant !== 'refresh_token')
      || !requestedGrants.includes('authorization_code')
    ) {
      return oauthError('invalid_client_metadata', 'Unsupported grant_types.');
    }
    const grantTypes = [...new Set(requestedGrants)];
    const responseTypes = [...new Set(metadata.response_types ?? ['code'])];
    if (responseTypes.length === 0 || responseTypes.some((response) => response !== 'code')) {
      return oauthError('invalid_client_metadata', 'Unsupported response_types.');
    }
    if (metadata.scope !== undefined && canonicalScope(metadata.scope) === null) {
      return oauthError('invalid_client_metadata', 'Unsupported scope.');
    }
    if (metadata.redirect_uris.length === 0 || metadata.redirect_uris.length > MAX_REDIRECT_URIS) {
      return oauthError('invalid_redirect_uri', `Provide between 1 and ${MAX_REDIRECT_URIS} loopback redirect URIs.`);
    }
    const redirectUris: string[] = [];
    for (const redirectUri of metadata.redirect_uris) {
      if (!isLoopbackRedirectUri(redirectUri)) {
        return oauthError('invalid_redirect_uri', 'Redirect URIs must use HTTP on a loopback host.');
      }
      if (!redirectUris.includes(redirectUri)) redirectUris.push(redirectUri);
    }

    const now = yield* Clock.currentTimeMillis;
    yield* cleanupExpired(now);
    yield* cleanupClients(now);
    const clientId = `client_${randomBytes(16).toString('base64url')}`;
    const clientName = sanitizeClientName(metadata.client_name);
    yield* queryDatabase(() => sql`
      INSERT INTO agent_oauth_client (id, name, redirectUris, createdAt)
      VALUES (${clientId}, ${clientName}, ${JSON.stringify(redirectUris)}, ${now})
    `.execute(db));
    return respond({
      client_id: clientId,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: grantTypes,
      response_types: responseTypes,
      ...(metadata.scope === undefined ? null : { scope: canonicalScope(metadata.scope) }),
    }, 201);
  });

  const handleAuthorizationCode = Effect.fn('OAuth.handleAuthorizationCode')(function*(params: Parameters, now: number) {
    const code = params.get('code');
    const redirectUri = params.get('redirect_uri');
    const clientId = params.get('client_id');
    const verifier = params.get('code_verifier');
    const requestedResource = params.get('resource');
    if (
      code === undefined || !TOKEN_PATTERN.test(code)
      || redirectUri === undefined || redirectUri.length === 0 || redirectUri.length > MAX_REDIRECT_URI_LENGTH
      || clientId === undefined || clientId.length === 0 || clientId.length > 256
      || verifier === undefined || !PKCE_VERIFIER.test(verifier)
    ) {
      return oauthError('invalid_request', 'Missing or invalid authorization_code token parameters.');
    }
    if (requestedResource !== undefined && requestedResource !== resource) {
      return oauthError('invalid_target', 'Invalid resource.');
    }
    const { rows } = yield* queryDatabase(() => sql<CodeRow>`
      DELETE FROM agent_oauth_code
      WHERE codeHash = ${hash(code)} AND expiresAt > ${now}
      RETURNING accountId, clientId, redirectUri, codeChallenge, scope, resource
    `.execute(db));
    const row = rows[0];
    if (row === undefined) return oauthError('invalid_grant', 'Authorization code is invalid or expired.');
    if (row.clientId !== clientId || row.redirectUri !== redirectUri || row.resource !== resource) {
      return oauthError('invalid_grant', 'Authorization code does not match this client or redirect.');
    }
    const computedChallenge = createHash('sha256').update(verifier).digest('base64url');
    if (!constantTimeEqual(computedChallenge, row.codeChallenge)) {
      return oauthError('invalid_grant', 'PKCE verification failed.');
    }
    const client = yield* findClient(row.clientId);
    if (client === null) return oauthError('invalid_grant', 'OAuth client no longer exists.');

    yield* cleanupExpired(now);
    const accessToken = opaqueToken();
    const refreshToken = opaqueToken();
    const grantId = `grant_${randomBytes(16).toString('base64url')}`;
    yield* queryDatabase(() => sql`
      INSERT INTO agent_oauth_grant (
        id, accountId, clientId, clientName, scope,
        accessTokenHash, accessExpiresAt, refreshTokenHash, refreshExpiresAt, createdAt
      ) VALUES (
        ${grantId}, ${row.accountId}, ${row.clientId}, ${client.name}, ${row.scope},
        ${hash(accessToken)}, ${now + ACCESS_TOKEN_TTL},
        ${hash(refreshToken)}, ${now + REFRESH_TOKEN_TTL}, ${now}
      )
    `.execute(db));
    const { rows: excess } = yield* queryDatabase(() => sql<{ id: string }>`
      SELECT id FROM agent_oauth_grant
      WHERE accountId = ${row.accountId}
      ORDER BY createdAt DESC
      LIMIT -1 OFFSET ${MAX_GRANTS_PER_ACCOUNT}
    `.execute(db));
    for (const old of excess) {
      yield* queryDatabase(() => sql`DELETE FROM agent_oauth_grant WHERE id = ${old.id}`.execute(db));
      notifyRevoke(old.id);
    }
    return tokenResponse(accessToken, refreshToken, row.scope);
  });

  const handleRefreshToken = Effect.fn('OAuth.handleRefreshToken')(function*(params: Parameters, now: number) {
    const refreshToken = params.get('refresh_token');
    const clientId = params.get('client_id');
    const requestedResource = params.get('resource');
    if (
      refreshToken === undefined || !TOKEN_PATTERN.test(refreshToken)
      || clientId === undefined || clientId.length === 0 || clientId.length > 256
    ) {
      return oauthError('invalid_request', 'Missing or invalid refresh token parameters.');
    }
    if (requestedResource !== undefined && requestedResource !== resource) {
      return oauthError('invalid_target', 'Invalid resource.');
    }
    const oldRefreshHash = hash(refreshToken);
    const { rows } = yield* queryDatabase(() => sql<{ id: string; clientId: string; scope: string }>`
      SELECT id, clientId, scope FROM agent_oauth_grant
      WHERE refreshTokenHash = ${oldRefreshHash} AND refreshExpiresAt > ${now}
    `.execute(db));
    const row = rows[0];
    if (row === undefined || row.clientId !== clientId) {
      return oauthError('invalid_grant', 'Refresh token is invalid, expired or revoked.');
    }
    const requestedScope = params.get('scope');
    const scope = requestedScope === undefined ? row.scope : canonicalScope(requestedScope);
    if (scope === null || !scopeAllowed(scope, row.scope)) {
      return oauthError('invalid_scope', 'Requested scope is not allowed for this grant.');
    }
    const accessToken = opaqueToken();
    const newRefreshToken = opaqueToken();
    const { rows: updated } = yield* queryDatabase(() => sql<{ id: string }>`
      UPDATE agent_oauth_grant
      SET accessTokenHash = ${hash(accessToken)},
          accessExpiresAt = ${now + ACCESS_TOKEN_TTL},
          refreshTokenHash = ${hash(newRefreshToken)},
          refreshExpiresAt = ${now + REFRESH_TOKEN_TTL},
          scope = ${scope}
      WHERE id = ${row.id} AND clientId = ${clientId}
        AND refreshTokenHash = ${oldRefreshHash} AND refreshExpiresAt > ${now}
      RETURNING id
    `.execute(db));
    if (updated.length === 0) return oauthError('invalid_grant', 'Refresh token was already used or revoked.');
    return tokenResponse(accessToken, newRefreshToken, scope);
  });

  const handleToken = Effect.fn('OAuth.handleToken')(function*(request: Request) {
    const body = yield* readParameters(request);
    if (!body.ok) return body.response;
    const grantType = body.params.get('grant_type');
    const now = yield* Clock.currentTimeMillis;
    yield* cleanupExpired(now);
    if (grantType === 'authorization_code') return yield* handleAuthorizationCode(body.params, now);
    if (grantType === 'refresh_token') return yield* handleRefreshToken(body.params, now);
    return oauthError('unsupported_grant_type', 'Unsupported grant_type.');
  });

  const handleRevoke = Effect.fn('OAuth.handleRevoke')(function*(request: Request) {
    const body = yield* readParameters(request);
    if (!body.ok) return body.response;
    const token = body.params.get('token');
    if (token === undefined || !TOKEN_PATTERN.test(token)) {
      return oauthError('invalid_request', 'Missing or invalid token.');
    }
    const clientId = body.params.get('client_id');
    const { rows } = yield* queryDatabase(() => sql<{ id: string; clientId: string }>`
      SELECT id, clientId FROM agent_oauth_grant
      WHERE accessTokenHash = ${hash(token)} OR refreshTokenHash = ${hash(token)}
      LIMIT 1
    `.execute(db));
    const row = rows[0];
    if (row === undefined) return emptyResponse();
    if (clientId !== undefined && clientId !== row.clientId) {
      return oauthError('invalid_client', 'Token does not belong to this client.', 400);
    }
    const { rows: deleted } = yield* queryDatabase(() => sql<{ id: string }>`
      DELETE FROM agent_oauth_grant WHERE id = ${row.id} RETURNING id
    `.execute(db));
    if (deleted.length > 0) notifyRevoke(row.id);
    return emptyResponse();
  });

  function protectedResourceMetadata() {
    return {
      resource,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
      scopes_supported: [...SCOPES],
    };
  }

  function authorizationServerMetadata() {
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...SCOPES],
      authorization_response_iss_parameter_supported: true,
    };
  }

  const handle = Effect.fn('OAuth.handle')(function*(request: Request): Effect.fn.Return<Response, OAuthStorageError | OAuthBodyError> {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    const method = request.method.toUpperCase();

    if (
      path === '/.well-known/oauth-protected-resource'
      || path === '/.well-known/oauth-protected-resource/mcp'
    ) {
      if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed('GET, HEAD');
      return metadataResponse(request, protectedResourceMetadata());
    }
    if (
      path === '/.well-known/oauth-authorization-server'
      || path === '/.well-known/oauth-authorization-server/mcp'
      || path === '/.well-known/openid-configuration'
      || path === '/.well-known/openid-configuration/mcp'
    ) {
      if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed('GET, HEAD');
      return metadataResponse(request, authorizationServerMetadata());
    }
    if (path === '/oauth/register') {
      if (method !== 'POST') return methodNotAllowed('POST');
      return yield* handleRegister(request);
    }
    if (path === '/oauth/authorize') {
      if (method !== 'GET' && method !== 'POST') return methodNotAllowed('GET, POST');
      return yield* handleAuthorize(request, url);
    }
    if (path === '/oauth/token') {
      if (method !== 'POST') return methodNotAllowed('POST');
      return yield* handleToken(request);
    }
    if (path === '/oauth/revoke') {
      if (method !== 'POST') return methodNotAllowed('POST');
      return yield* handleRevoke(request);
    }
    return respond({ error: 'not_found', error_description: 'Not found.' }, 404);
  }, Effect.catchTag(['OAuthStorageError', 'OAuthBodyError'], () => Effect.succeed(
    oauthError('server_error', 'The authorization server could not complete the request.', 500),
  )));

  const authenticate = Effect.fn('OAuth.authenticate')(function*(request: Request): Effect.fn.Return<{ accountId: string; id: string; name: string; scope: string } | null, OAuthStorageError> {
    const authorization = request.headers.get('authorization');
    if (authorization === null) return null;
    const match = /^Bearer[ \t]+(\S+)$/i.exec(authorization.trim());
    const token = match?.[1];
    if (token === undefined || token.length > 512) return null;
    const now = yield* Clock.currentTimeMillis;
    const { rows } = yield* queryDatabase(() => sql<{
      id: string;
      accountId: string;
      clientName: string;
      scope: string;
      accessExpiresAt: number;
      refreshExpiresAt: number;
    }>`
      SELECT id, accountId, clientName, scope, accessExpiresAt, refreshExpiresAt
      FROM agent_oauth_grant
      WHERE accessTokenHash = ${hash(token)}
    `.execute(db));
    const row = rows[0];
    if (row === undefined) return null;
    if (row.accessExpiresAt <= now) {
      if (row.refreshExpiresAt <= now) {
        const { rows: deleted } = yield* queryDatabase(() => sql<{ id: string }>`
          DELETE FROM agent_oauth_grant WHERE id = ${row.id} RETURNING id
        `.execute(db));
        if (deleted.length > 0) notifyRevoke(row.id);
      }
      return null;
    }
    return { accountId: row.accountId, id: row.id, name: row.clientName, scope: row.scope };
  });

  const disconnect = Effect.fn('OAuth.disconnect')(function*(accountId: string) {
    for (const [key, entry] of pairCodes) {
      if (entry.accountId === accountId) pairCodes.delete(key);
    }
    const { rows: grants } = yield* queryDatabase(() => sql<{ id: string }>`
      DELETE FROM agent_oauth_grant WHERE accountId = ${accountId} RETURNING id
    `.execute(db));
    yield* queryDatabase(() => sql`DELETE FROM agent_oauth_code WHERE accountId = ${accountId}`.execute(db));
    for (const grant of grants) notifyRevoke(grant.id);
  });

  function unpair(sessionId: string | null) {
    for (const [key, entry] of pairCodes) {
      if (entry.sessionId === sessionId) pairCodes.delete(key);
    }
  }

  return { pair, unpair, handle, authenticate, disconnect };
});
