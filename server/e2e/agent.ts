import { equal, ok } from 'node:assert/strict';
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { z } from 'zod';
import { designJourney } from './design';

const response = z.object({
  status: z.string(),
  uploadUrl: z.string().optional(),
  downloadUrl: z.string().optional(),
  asset: z.string().optional(),
  lastTransfer: z.object({ ok: z.boolean(), asset: z.string() }).optional(),
  sessionId: z.string().optional(),
  readinessToken: z.string().optional(),
  characters: z.array(z.string()).optional(),
  theme: z.string().optional(),
  transparency: z.number().optional(),
});
const content = z.object({ content: z.array(z.object({ text: z.string() })) });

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
  const html = await consent.text();
  ok(html.includes('Maestro MCP'));
  ok(html.includes('lang="en"') && html.includes('sample statistics') && html.includes('each design separately'));
  const body = new URLSearchParams();
  new HTMLRewriter().on('input[name="oauth_query"]', {
    element(node) {
      const value = node.getAttribute('value');
      ok(value);
      body.set('oauth_query', value.replaceAll('&amp;', '&'));
    },
  }).transform(html);
  const signed = body.get('oauth_query');
  ok(signed);
  const endpoint = new URL(authorization.pathname, origin);
  const changed = new URLSearchParams(signed);
  changed.set('state', crypto.randomUUID());
  const invalid = await fetch(endpoint, {
    method: 'POST', body: new URLSearchParams({ decision: 'deny', oauth_query: changed.toString() }), redirect: 'manual',
  });
  equal(invalid.status, 400);
  const noCode = await fetch(endpoint, {
    method: 'POST', headers: { 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.5' },
    body: new URLSearchParams({ decision: 'approve', oauth_query: signed }), redirect: 'manual',
  });
  equal(noCode.status, 400);
  const errorPage = await noCode.text();
  ok(errorPage.includes('lang="ru"') && errorPage.includes('aria-invalid="true"'));
  ok(errorPage.includes('Код неверный') && errorPage.includes('Каждый макет нужно одобрить отдельно'));
  body.set('decision', 'approve');
  body.set('pairing_code', pairingCode);
  const redirect = await fetch(endpoint, { method: 'POST', body, redirect: 'manual' });
  equal(redirect.status, 302);
  const callback = new URL(redirect.headers.get('location') ?? '');
  equal(callback.searchParams.get('state'), state);
  const authorizationCode = callback.searchParams.get('code');
  ok(authorizationCode);
  equal(await auth(provider, { serverUrl, authorizationCode }), 'AUTHORIZED');
  const issued = tokens?.refresh_token;
  ok(issued);
  equal(await auth(provider, { serverUrl }), 'AUTHORIZED');
  ok(tokens?.refresh_token && tokens.refresh_token !== issued);
  const client = new Client({ name: 'Maestro MCP', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(serverUrl, { authProvider: provider }));
  const call = async (name: string, args: object = {}) => {
    const result = await client.callTool({ name, arguments: { ...args } });
    const text = content.parse(result).content[0]?.text;
    ok(text);
    return response.parse(JSON.parse(text));
  };
  const status = () => call('get_connection_status');
  async function ticket(lastOk = true) {
    for (let n = 0; n < 20; n++) {
      const current = await status();
      if (current.status === 'ready') {
        if (current.lastTransfer) equal(current.lastTransfer.ok, lastOk);
        return { requestId: crypto.randomUUID(), sessionId: current.sessionId, readinessToken: current.readinessToken };
      }
      equal(current.status, 'busy');
      await Bun.sleep(150);
    }
    throw new Error('Phone did not finish transfer');
  }
  async function uploadPortrait(mood: 'waiting' | 'happy', lastOk = true) {
    const params = await ticket(lastOk);
    const upload = await call('begin_character_upload', params);
    equal(upload.status, 'upload');
    ok(upload.uploadUrl && upload.asset);
    equal(new URL(upload.uploadUrl).origin, origin);
    const file = Bun.file(`assets/portraits/roxy_${mood}.webp`);
    ok(file.size > 32_768);
    const put = await fetch(upload.uploadUrl, { method: 'PUT', body: await file.arrayBuffer() });
    equal(put.ok, true, 'Portrait upload');
    await ticket();
    const replay = await call('begin_character_upload', params);
    equal(replay.status, 'ok');
    equal(replay.asset, upload.asset);
    equal(replay.uploadUrl, undefined);
    return upload.asset;
  }

  async function preview(theme: string, happy: boolean) {
    const params = { ...await ticket(), theme, transparency: 50, happy };
    const result = await call('preview_widget', params);
    equal(result.status, 'preview');
    ok(result.downloadUrl);
    equal(new URL(result.downloadUrl).origin, origin);
    const get = await fetch(result.downloadUrl);
    equal(get.ok, true, 'Preview download');
    const image = Buffer.from(await get.arrayBuffer());
    equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    ok(image.length > 1024 && image.length <= 1_048_576);
    equal((await fetch(result.downloadUrl)).ok, false);
    await ticket();
    equal((await call('preview_widget', { ...params, happy: !happy })).status, 'rejected');
    equal((await call('preview_widget', params)).status, 'ok');
    return image;
  }

  async function verifyRevoked() {
    ok(tokens);
    const denied = await fetch(serverUrl, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    equal(denied.status, 401);
    return { status: 'revoked' };
  }

  let pendingUpload: string | undefined;
  return {
    design: designJourney(client, origin),
    verifyRevoked,
    async revoke() {
      equal((await status()).status, 'ready');
      ok(tokens && registration);
      const request = new URLSearchParams({ client_id: registration.client_id, token: tokens.access_token });
      const revoked = await fetch(new URL('/oauth/revoke', origin), { method: 'POST', body: request });
      ok(revoked.ok);
      return verifyRevoked();
    },
    async importPortrait() {
      const bad = await call('begin_character_upload', await ticket());
      ok(bad.uploadUrl);
      equal(new URL(bad.uploadUrl).origin, origin);
      await fetch(bad.uploadUrl, { method: 'PUT', body: 'invalid portrait' });
      const invalid = await call('create_character', {
        ...await ticket(false), name: 'Invalid portrait', palette: 'miku', waiting: bad.asset,
      });
      equal(invalid.status, 'rejected');
      const waiting = await uploadPortrait('waiting', false);
      const happy = await uploadPortrait('happy');
      const create = { ...await ticket(), name: 'Maestro portrait', palette: 'miku', waiting, happy };
      const created = await call('create_character', create);
      equal(created.status, 'applied');
      ok(created.theme && created.theme.startsWith('custom-'));
      equal((await call('create_character', create)).theme, created.theme);
      const before = await call('get_widget_settings', { sessionId: (await ticket()).sessionId });
      equal(before.theme, 'emilia');
      equal(before.characters?.filter((item) => item.startsWith('custom-')).length, 1);
      const first = await preview(created.theme, false);
      const second = await preview(created.theme, true);
      ok(!first.equals(second), 'The two moods should render different portraits');
      const saved = await call('update_widget_settings', { ...await ticket(), patch: { theme: created.theme } });
      equal(saved.theme, created.theme);
      return saved;
    },
    async beginUnfinishedUpload() {
      const result = await call('begin_character_upload', await ticket());
      ok(result.uploadUrl);
      equal(new URL(result.uploadUrl).origin, origin);
      pendingUpload = result.uploadUrl;
      return { status: result.status };
    },
    async verifyDisconnected() {
      const disconnected = await status();
      equal(disconnected.status, 'unavailable');
      ok(pendingUpload);
      const late = await fetch(pendingUpload, { method: 'PUT', body: 'late' });
      equal(late.ok, false);
      return disconnected;
    },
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
      const attempts = [edit, { ...edit, requestId: crypto.randomUUID() }];
      const results = await Promise.all(attempts.map((attempt) => call('update_widget_settings', attempt)));
      equal(results.filter((result) => result.status === 'applied').length, 1);
      ok(results.some((result) => result.status === 'busy' || result.status === 'recheck_required'));
      const accepted = attempts.find((_, index) => results[index]?.status === 'applied');
      ok(accepted);
      const saved = await call('update_widget_settings', accepted);
      equal(saved.status, 'applied');
      equal(saved.theme, 'emilia');
      equal(saved.transparency, 50);
      equal((await call('update_widget_settings', { ...edit, requestId: crypto.randomUUID() })).status, 'recheck_required');
      equal((await call('update_widget_settings', { ...accepted, patch: { theme: '2b' } })).status, 'rejected');
      return saved;
    },
  };
}
