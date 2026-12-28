// Bun owns HTTP streams and the Better Auth integrations. Requests and results
// travel over a private pipe, separate from the public origin and the token store.
import { Database } from 'bun:sqlite';
import { hash } from 'node:crypto';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins';
import { makeAgentOAuth } from './agentOAuth';
import { connect, type Native, type Settings } from './native';

const noStore = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
function response(status: number, body = '') {
  return new Response(body || null, {
    status, headers: body ? { ...noStore, 'content-type': 'application/json' } : noStore,
  });
}

export async function makeBackend(config: Settings) {
  const db = new Database(config.databasePath, { create: true });
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA foreign_keys = ON');
  const options = {
    database: db, baseURL: config.url, secret: config.secret,
    plugins: [bearer({ requireSignature: true })],
    socialProviders: { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } },
    user: { deleteUser: { enabled: true } },
  } satisfies BetterAuthOptions;
  const auth = betterAuth(options);
  let service: Native;
  let oauth: Awaited<ReturnType<typeof makeAgentOAuth>>;
  try {
    await (await getMigrations(options)).runMigrations();
    oauth = await makeAgentOAuth(db, config.url, config.secret, (event) => service.call(event));
    service = await connect(config);
  } catch (error) {
    db.close();
    throw error;
  }

  async function handle(request: Request, remote: string) {
    const { method, headers } = request;
    const path = new URL(request.url).pathname;
    if (path.startsWith('/oauth/') || path.startsWith('/.well-known/')) return oauth.handle(request);
    if (path === '/mcp') {
      if (headers.has('origin') && headers.get('origin') !== config.url) return response(403);
      const identity = await oauth.authenticate(request);
      if (!identity) return new Response(null, {
        status: 401, headers: { ...noStore, 'www-authenticate': 'Bearer resource_metadata="' + config.url + '/.well-known/oauth-protected-resource/mcp"' },
      });
      if (method !== 'POST') return new Response(null, { status: 405, headers: { ...noStore, allow: 'POST' } });
      const accept = headers.get('accept') ?? '';
      if (!accept.includes('application/json') || !accept.includes('text/event-stream')) return response(406);
      if (headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return response(415);
      const result = await service.call({ kind: 'mcp', ...identity, body: await request.text() }, request);
      return response(result.status, result.body);
    }
    const token = /^Bearer (\S+)$/iu.exec(headers.get('authorization') ?? '')?.[1];
    const credentials = new Headers(token ? { authorization: 'Bearer ' + token } : {});
    const session = token ? await auth.api.getSession({ headers: credentials }) : null;
    const account = session?.user.id ?? '';
    const body = await request.text();
    const result = await service.call({
      method, path, body, remote, account, login: token ? hash('sha256', token) : '',
      session: headers.get('x-agent-session') ?? '',
    }, request);
    switch (result.action) {
      case 'signin': {
        const { nonce, token: idToken }: { nonce: string; token: string } = JSON.parse(body);
        const signed = await auth.api.signInSocial({
          body: { provider: 'google', idToken: { token: idToken, nonce } }, asResponse: true,
        });
        const bearerToken = signed.ok && signed.headers.get('set-auth-token');
        return bearerToken ? response(200, JSON.stringify({ token: bearerToken })) : response(401, '{"_tag":"Unauthorized"}');
      }
      case 'signout':
      case 'delete': {
        if (!account) return response(401);
        await oauth.disconnect(account);
        if (result.action === 'signout') await auth.api.signOut({ headers: credentials });
        else {
          const deleted = await auth.api.deleteUser({ headers: credentials, body: {}, asResponse: true });
          if (!deleted.ok) return response(409, '{"_tag":"Conflict"}');
        }
        return response(204);
      }
      default: return response(result.status, result.body);
    }
  }

  async function transfer(request: Request) {
    const path = new URL(request.url).pathname;
    const { method, headers } = request;
    const result = await service.call({
      kind: 'transfer', path, method, length: headers.get('content-length') ?? '',
      encoding: headers.get('content-encoding') ?? '', chunked: headers.has('transfer-encoding'),
    }, request);
    return result.stream ? new Response(result.stream, {
      status: 200, headers: { ...noStore, 'content-type': 'application/octet-stream' },
    }) : response(result.status);
  }

  return {
    exited: service.exited,
    maxBytes: service.limits.maxBytesPerImage,
    async handler(request: Request, remote = 'local') {
      try { return await handle(request, remote); }
      catch { return response(request.signal.aborted ? 499 : 500); }
    },
    async transfer(request: Request) {
      try { return await transfer(request); }
      catch { return response(request.signal.aborted ? 499 : 500); }
    },
    async close() {
      try { await service.close(); } finally { db.close(); }
    },
  };
}

function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error('Missing ' + key);
  return value;
}

if (import.meta.main) {
  const url = new URL(required('LEADERBOARD_URL'));
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.href !== url.origin + '/') throw new Error('Expected an HTTPS or local origin');
  const secret = required('BETTER_AUTH_SECRET');
  if (secret.length < 32) throw new Error('Expected a Better Auth secret of at least 32 characters');
  const app = await makeBackend({
    databasePath: process.env.LEADERBOARD_DB ?? 'ankistreak.db', url: url.origin, secret,
    googleClientId: required('GOOGLE_CLIENT_ID'), googleClientSecret: required('GOOGLE_CLIENT_SECRET'),
  });
  const hostname = process.env.HOST ?? '127.0.0.1';
  const api = Bun.serve({
    hostname, port: Number(process.env.PORT ?? '3000'), idleTimeout: 45, maxRequestBodySize: 32_768,
    fetch: (req, server) => app.handler(req, server.requestIP(req)?.address),
  });
  const files = Bun.serve({
    hostname, port: Number(process.env.TRANSFER_PORT ?? '3001'), idleTimeout: 75, maxRequestBodySize: app.maxBytes,
    fetch: app.transfer,
  });
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    await Promise.all([api.stop(true), files.stop(true)]);
    await app.close();
  }
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
  void app.exited.then(() => {
    if (!stopping) { process.exitCode = 1; return stop(); }
  });
}
