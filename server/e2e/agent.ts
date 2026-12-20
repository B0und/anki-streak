import { equal, ok } from 'node:assert/strict';
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { Schema } from 'effect';

const response = Schema.fromJsonString(Schema.Struct({
  status: Schema.String,
  sessionId: Schema.optional(Schema.String),
  readinessToken: Schema.optional(Schema.String),
  theme: Schema.optional(Schema.String),
  transparency: Schema.optional(Schema.Number),
}));
const content = Schema.Struct({ content: Schema.Array(Schema.Struct({ text: Schema.String })) });

export async function connectHarness(origin: string, pairingCode: string) {
  const serverUrl = new URL('/mcp', origin);
  const redirectUrl = 'http://127.0.0.1:19876/callback';
  const state = crypto.randomUUID();
  let registration: OAuthClientInformationMixed | undefined;
  let tokens: OAuthTokens | undefined;
  let authorization: URL | undefined;
  let verifier = '';
  const provider: OAuthClientProvider = {
    redirectUrl,
    clientMetadata: {
      client_name: 'Maestro MCP', redirect_uris: [redirectUrl], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    },
    clientInformation: () => registration,
    saveClientInformation: (info) => { registration = info; },
    tokens: () => tokens,
    saveTokens: (credentials) => { tokens = credentials; },
    state: () => state,
    saveCodeVerifier: (code) => { verifier = code; },
    codeVerifier: () => verifier,
    redirectToAuthorization: (url) => { authorization = url; },
  };
  equal(await auth(provider, { serverUrl }), 'REDIRECT');
  ok(authorization);
  equal(authorization.origin, origin);
  const consent = await fetch(authorization);
  equal(consent.status, 200);
  ok((await consent.text()).includes('Maestro MCP'));
  const body = new URLSearchParams(authorization.search);
  body.set('decision', 'approve');
  body.set('pairing_code', pairingCode);
  const redirect = await fetch(new URL(authorization.pathname, origin), { method: 'POST', body, redirect: 'manual' });
  equal(redirect.status, 302);
  const callback = new URL(redirect.headers.get('location') ?? '');
  equal(callback.searchParams.get('state'), state);
  const authorizationCode = callback.searchParams.get('code');
  ok(authorizationCode);
  equal(await auth(provider, { serverUrl, authorizationCode }), 'AUTHORIZED');
  const client = new Client({ name: 'Maestro MCP', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(serverUrl, { authProvider: provider }));
  const call = async (name: string, args: object = {}) => {
    const result = await client.callTool({ name, arguments: { ...args } });
    const text = Schema.decodeUnknownSync(content)(result).content[0]?.text;
    return Schema.decodeUnknownSync(response)(text);
  };
  const status = () => call('get_connection_status');
  return {
    close: () => client.close(),
    status,
    async edit() {
      const first = await status();
      equal(first.status, 'ready');
      const { sessionId } = first;
      const previous = await call('get_widget_settings', { sessionId });
      equal(previous.status, 'ok');
      const ready = await status();
      equal(ready.status, 'ready');
      equal(ready.sessionId, sessionId);
      const edit = {
        sessionId, requestId: crypto.randomUUID(), readinessToken: ready.readinessToken,
        patch: { theme: 'emilia', transparency: 50 },
      };
      const invalid = await client.callTool({
        name: 'update_widget_settings',
        arguments: { ...edit, patch: { theme: '2b', transparency: 101 } },
      });
      equal(invalid.isError, true);
      const unchanged = await call('get_widget_settings', { sessionId });
      equal(unchanged.theme, previous.theme);
      equal(unchanged.transparency, previous.transparency);
      const fresh = await status();
      equal(fresh.status, 'ready');
      edit.readinessToken = fresh.readinessToken;
      const saved = await call('update_widget_settings', edit);
      equal(saved.status, 'applied');
      equal(saved.theme, 'emilia');
      equal(saved.transparency, 50);
      equal((await call('update_widget_settings', edit)).status, 'applied');
      equal((await call('update_widget_settings', { ...edit, requestId: crypto.randomUUID() })).status, 'recheck_required');
      equal((await call('update_widget_settings', { ...edit, patch: { theme: '2b' } })).status, 'rejected');
      return saved;
    },
  };
}
