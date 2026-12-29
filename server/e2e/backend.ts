import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectHarness } from './agent';
import { openProcess } from '../native';
import { makeBackend } from '../transport';

export const fixtureGoogleClientId = 'leaderboard-test.apps.googleusercontent.com';
export const fixtureIdentities = ['alice', 'bob', 'carol'] as const;
export type FixtureIdentity = typeof fixtureIdentities[number];

export const fixtureConfig = (url: string) => ({
  url,
  secret: 'local-leaderboard-test-secret-only-2026',
  googleClientId: fixtureGoogleClientId,
  googleClientSecret: 'local-test',
});

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'leaderboard-test', alg: 'RS256' };
const googleCertsUrl = 'https://www.googleapis.com/oauth2/v3/certs';
type JsonFields = Readonly<Record<string, string | number | boolean>>;

function encodePart(value: JsonFields) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function fixtureGoogleToken(sub: string, nonce: string, audience = fixtureGoogleClientId) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    sub, nonce, iss: 'https://accounts.google.com', aud: audience, iat, exp: iat + 300,
    name: sub, email: `${sub}@example.test`, email_verified: true,
  };
  const unsigned = `${encodePart({ alg: 'RS256', kid: jwk.kid })}.${encodePart(claims)}`;
  return `${unsigned}.${sign('sha256', Buffer.from(unsigned), keys.privateKey).toString('base64url')}`;
}

// Both app fixtures use the normal challenge exchange. Only a fixture's
// placeholder credential is replaced, and only on its own loopback server.
export async function fixtureSignIn(request: Request, account: FixtureIdentity) {
  const data = await request.clone().json() as { token: string; nonce: string };
  if (data.token !== 'fixture') return;
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  const body = JSON.stringify({ nonce: data.nonce, token: fixtureGoogleToken(account, data.nonce) });
  return new Request(request.url, { method: 'POST', headers, body });
}

export function installGoogleFixtureFetch() {
  const plainFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (request: RequestInfo | URL, options?: RequestInit) => {
    const url = typeof request === 'string' ? request : 'url' in request ? request.url : request.href;
    if (url === googleCertsUrl) return Response.json({ keys: [jwk] });
    const { hostname } = new URL(url);
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
      throw new Error(`Unexpected external request in local Friends backend: ${url}`);
    }
    return plainFetch(request, options);
  }, { preconnect: plainFetch.preconnect });
  return () => { globalThis.fetch = plainFetch; };
}

export async function createFriendsBackend(url = 'http://127.0.0.1:8787') {
  const dir = await mkdtemp(join(tmpdir(), 'anki-streak-test-'));
  const cleanup = () => rm(dir, { force: true, recursive: true });
  const app = await makeBackend({ ...fixtureConfig(url), databasePath: join(dir, 'friends.db') })
    .catch(async (error) => { await cleanup(); throw error; });
  return {
    directory: dir,
    handler: (request: Request) => new URL(request.url).pathname.startsWith('/v1/transfer/')
      ? app.transfer(request) : app.handler(request),
    async close() { try { await app.close(); } finally { await cleanup(); } },
  };
}

async function runFixture(maestro: boolean) {
  const restore = installGoogleFixtureFetch();
  let backend: Awaited<ReturnType<typeof createFriendsBackend>>;
  let harness: Awaited<ReturnType<typeof connectHarness>> | undefined;
  const control = maestro ? await openProcess('target/blood/streak-maestro') : undefined;
  const server = Bun.serve({
    hostname: '127.0.0.1', port: maestro ? 8787 : 0, idleTimeout: 75,
    fetch: dispatch,
  });
  const origin = server.url.origin;
  backend = await createFriendsBackend(origin);
  if (!maestro) process.stdout.write(origin + '\n');

  function reply({ body, status }: { body: string; status: number }) {
    return new Response(body || null, { status, headers: { 'content-type': 'application/json' } });
  }
  async function dispatch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const post = request.method === 'POST';
    if (!backend) return new Response(null, { status: 503 });
    if (!control) {
      if (post && path === '/__e2e/close') {
        setImmediate(() => void stop());
        return new Response(null, { status: 204 });
      }
      if (post && path === '/__e2e/google') {
        const { subject, nonce, audience } = await request.json() as { subject: FixtureIdentity; nonce: string; audience?: string };
        if (!fixtureIdentities.includes(subject) || !nonce) return new Response(null, { status: 400 });
        return Response.json({ token: fixtureGoogleToken(subject, nonce, audience) });
      }
      return backend.handler(request);
    }
    if (path === '/__e2e/ready') return Response.json({ pid: process.pid });
    if (path === '/fixture/health') return Response.json({ fixture: true });
    if (post && path === '/__e2e/reset/friends') {
      await harness?.close();
      harness = undefined;
      const previous = backend;
      backend = await createFriendsBackend(origin);
      await previous.close();
      await control.call({ kind: 'reset' });
      return Response.json({ reset: true });
    }
    if (post && path === '/fixture/agent') {
      const action = url.searchParams.get('action');
      if (action === 'idle') {
        const first = await control.call({ kind: 'idle' });
        if (JSON.parse(first.body).status === 'renew') return reply(first);
        await Bun.sleep(1000);
        return reply(await control.call({ kind: 'idle' }));
      }
      if (action === 'pair') {
        await harness?.close();
        harness = await connectHarness(origin, await request.text());
        return Response.json({ status: 'paired' });
      }
      if (!harness) return new Response(null, { status: 409 });
      if (action === 'revoke') return Response.json(await harness.revoke());
      if (action === 'verify-revoked') return Response.json(await harness.verifyRevoked());
      if (action === 'unfinished') return Response.json(await harness.beginUnfinishedUpload());
      if (action === 'disconnected') return Response.json(await harness.verifyDisconnected());
      if (action === 'portrait') return Response.json(await harness.importPortrait());
      if (action === 'design') return Response.json(await harness.design.begin());
      if (action === 'design-result') return Response.json(await harness.design.verify('applied'));
      if (action === 'design-denied') return Response.json(await harness.design.verify('denied'));
      return Response.json(action === 'edit' ? await harness.edit() : await harness.status());
    }
    if (post && path === '/fixture/identity') {
      const { subject } = await request.json() as { subject?: unknown };
      return reply(await control.call({ kind: 'subject', path, account: String(subject) }));
    }
    if (path === '/fixture/invite') {
      return reply(await control.call({ kind: 'subject', path, account: url.searchParams.get('subject') ?? '' }));
    }
    if (post && path.startsWith('/fixture/')) return reply(await control.call({ kind: 'arm', path }));
    if (!path.startsWith('/v1/') || path.startsWith('/v1/transfer/')) return backend.handler(request);

    const plan = await control.call({ kind: 'before', path });
    if (plan.status !== 200) return reply(plan);
    if (plan.action === 'expire') {
      const expired = await backend.handler(new Request(new URL('/v1/auth/sign-out', origin), {
        method: 'POST', headers: { authorization: request.headers.get('authorization') ?? '' },
      }));
      if (!expired.ok) throw new Error('Could not expire the test session');
    }
    if (post && plan.action === 'sign') {
      const account = plan.body as FixtureIdentity;
      const signed = await fixtureSignIn(request, account);
      if (!signed) return backend.handler(request);
      const response = await backend.handler(signed);
      if (response.ok) {
        const { token } = await response.clone().json() as { token: string };
        await control.call({ kind: 'login', login: token, account });
      }
      return response;
    }
    const saved = await backend.handler(request);
    if (plan.action === 'lose') {
      if (!saved.ok) throw new Error('Expected ' + path + ' to succeed before losing its response');
      return new Response(null, { status: 503 });
    }
    if (plan.action === 'invite' && saved.ok) {
      const login = request.headers.get('authorization')?.replace(/^Bearer /u, '') ?? '';
      const { code } = await saved.clone().json() as { code: string };
      await control.call({ kind: 'invited', login, body: code });
    }
    if (plan.action === 'poll' && saved.status === 204) await control.call({ kind: 'renew' });
    return saved;
  }
  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    await harness?.close();
    await server.stop(true);
    await backend.close();
    await control?.close();
    restore();
  }
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}

if (import.meta.main) await runFixture(Bun.argv.includes('--maestro'));
