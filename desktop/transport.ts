import { Schema } from 'effect';
import { appSession, friendsRoutes, googleChallenge } from '../src/friendsProtocol';
import { authFor, transportPolicy, transportRequest, type Transport } from '../src/transport';

const fixture = process.env.ANKI_STREAK_DESKTOP_FIXTURE === '1';
const port = process.env.FRIENDS_E2E_PORT ?? '8787';
export const serviceOrigin = fixture ? 'http://127.0.0.1:' + Number(port) : 'https://192.145.45.73';
const secret = { service: 'com.ankistreak.anime', name: 'friends' };
const loginOrigin = 'http://localhost:43829';

// Google Identity Services uses a registered JavaScript origin. The random path is
// private to this sign-in, and only the service can validate the signed nonce.
async function credential(value: unknown, openUrl: (url: string) => void, signal: AbortSignal) {
  const { nonce, webClientId } = Schema.decodeUnknownSync(googleChallenge)(value);
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(webClientId)) throw new Error('Invalid Google client');
  if (fixture) return { nonce, token: 'fixture' };
  const path = '/' + crypto.randomUUID();
  const result = Promise.withResolvers<string>();
  const html = `<!doctype html><meta charset="utf-8"><title>Anki Streak</title>
  <style>body{font:18px system-ui;color-scheme:light dark;margin:15vh auto;max-width:22em}</style>
  <h1>Anki Streak</h1><main><div id="google"></div></main>
  <script src="https://accounts.google.com/gsi/client"></script>
  <script nonce="${nonce}">
  google.accounts.id.initialize({client_id:"${webClientId}",nonce:"${nonce}",callback: async ({credential}) => {
    const response = await fetch(location.pathname, {method:"POST",body:credential,headers:{"Content-Type":"application/jwt"}});
    if (response.ok) window.close();
    document.querySelector("main").textContent = "↩ Anki Streak";
  }});
  google.accounts.id.renderButton(document.querySelector("#google"),{type:"standard",size:"large"});
  </script>`;
  const listener = Bun.serve({
    hostname: '127.0.0.1', port: 43_829, maxRequestBodySize: 16_384,
    async fetch(request) {
      if (request.headers.get('host') !== 'localhost:43829' || new URL(request.url).pathname !== path) {
        return new Response(null, { status: 404 });
      }
      if (request.method === 'GET') {
        return new Response(html, { headers: {
          'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'strict-origin',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; frame-ancestors 'none'`,
        } });
      }
      if (request.method !== 'POST' || request.headers.get('origin') !== loginOrigin
        || request.headers.get('content-type') !== 'application/jwt') return new Response(null, { status: 403 });
      result.resolve(await request.text());
      return new Response(null, { status: 204 });
    },
  });
  const cancel = () => result.resolve('');
  signal.addEventListener('abort', cancel);
  try {
    openUrl(loginOrigin + path);
    return { nonce, token: await result.promise };
  } finally {
    signal.removeEventListener('abort', cancel);
    await listener.stop();
  }
}

export function createTransport(openUrl: (url: string) => void, onUnauthorized?: () => void): Transport {
  let token: string | null = null;
  let loaded = false;
  let pending: Awaited<ReturnType<typeof credential>> | undefined;
  let prompt: AbortController | undefined;
  const requests = new Map<string, AbortController>();
  async function save(next: string | null) {
    if (!fixture) {
      if (next) await Bun.secrets.set({ ...secret, value: next });
      else await Bun.secrets.delete(secret);
    }
    token = next;
  }
  return async (id, value) => {
    switch (id) {
      case 'status':
        if (!loaded && !fixture) token = await Bun.secrets.get(secret).catch(() => null);
        loaded = true;
        return { signedIn: !!token };
      case 'abort':
        requests.get(Schema.decodeUnknownSync(Schema.Struct({requestId: Schema.String}))(value).requestId)?.abort();
        return null;
      case 'clear':
        prompt?.abort();
        pending = undefined;
        await save(null);
        return null;
      case 'credential': {
        prompt?.abort();
        prompt = new AbortController();
        const signal = AbortSignal.any([prompt.signal, AbortSignal.timeout(300_000)]);
        pending = await credential(value, openUrl, signal);
        return pending.token ? { ok: true } : { cancelled: true };
      }
      case 'exchange': {
        const input = pending;
        pending = undefined;
        if (!input || input.nonce !== Schema.decodeUnknownSync(Schema.Struct({nonce: Schema.String}))(value).nonce) {
          return { status: 400, stored: false };
        }
        const response = await fetch(serviceOrigin + friendsRoutes.signIn, {
          method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input), signal: AbortSignal.timeout(transportPolicy.readTimeoutMs),
        });
        if (response.ok) await save(Schema.decodeUnknownSync(appSession)(await response.json()).token);
        return { status: response.status, stored: response.ok };
      }
      case 'request': {
        const { method, path, body, sessionId, requestId } = Schema.decodeUnknownSync(transportRequest)(value);
        const auth = authFor(method, path);
        if (!auth || auth === 'exchange') throw new Error('Unsupported request');
        const headers = new Headers({ 'content-type': 'application/json' });
        const current = token;
        if (auth === 'session') {
          if (!current) return { status: 401, body: null };
          headers.set('authorization', 'Bearer ' + current);
        }
        if (sessionId) headers.set(transportPolicy.sessionHeader, sessionId);
        const timeout = path === transportPolicy.pollPath ? transportPolicy.pollTimeoutMs : transportPolicy.readTimeoutMs;
        const controller = new AbortController();
        requests.set(requestId, controller);
        try {
          const response = await fetch(serviceOrigin + path, {
            method, headers, body: JSON.stringify(body), redirect: 'error',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]),
          });
          if (response.status === 401 && auth === 'session' && current === token) {
            await save(null);
            onUnauthorized?.();
          }
          return { status: response.status, body: await response.text() || null };
        } finally {
          requests.delete(requestId);
        }
      }
      default: throw new Error('Unknown transport operation');
    }
  };
}
