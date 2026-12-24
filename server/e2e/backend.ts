// @effect-diagnostics unstableApiUsage:off -- This module shares the pinned HttpApi server setup used by Friends E2E.
import { generateKeyPairSync, sign } from 'node:crypto';

import { Effect, Exit, Layer, Scope } from 'effect';
import { HttpRouter, HttpServer } from 'effect/http';

import { makeFriendsServer } from '../friendsServer';

export const fixtureGoogleClientId = 'leaderboard-test.apps.googleusercontent.com';
export const fixtureIdentities = ['alice', 'bob', 'carol'] as const;
export type FixtureIdentity = typeof fixtureIdentities[number];

export const fixtureConfig = (url: string) => ({
  databasePath: ':memory:',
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
  const scope = Scope.makeUnsafe();
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void));
  const app = await Effect.runPromise(makeFriendsServer(fixtureConfig(url)).pipe(
    Scope.provide(scope), Effect.onError(() => Scope.close(scope, Exit.void)),
  ));
  const web = HttpRouter.toWebHandler(app.routes.pipe(Layer.provide(HttpServer.layerServices)), { disableLogger: true });
  return {
    handler: (request: Request) => new URL(request.url).pathname.startsWith('/v1/transfer/') ? app.transfer(request) : web.handler(request),
    async close() {
      try {
        await web.dispose();
      } finally {
        await close();
      }
    },
  };
}
