import { deepEqual, equal, ok } from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mock } from 'bun:test';

import { Effect, Layer, Schema } from 'effect';
import { FetchHttpClient, HttpRouter, HttpServer } from 'effect/http';
import { HttpApiClient } from 'effect/http-api';
import { createActor, waitFor } from 'xstate';

import { FriendsApi } from '../server/friendsApi';
import { makeFriendsServer } from '../server/friendsServer';
import { appSession, createdInvite, friendInviteLink, friendsBoard, googleChallenge, invitePreview } from '../src/friendsProtocol';

const plainFetch = globalThis.fetch;
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'leaderboard-test', alg: 'RS256' };
const fixtureClient = 'leaderboard-test.apps.googleusercontent.com';
const config = {
  databasePath: ':memory:',
  url: 'http://localhost:3000',
  secret: 'local-leaderboard-test-secret-only-2026',
  googleClientId: fixtureClient,
  googleClientSecret: 'local-test',
};

type JsonFields = Readonly<Record<string, string | number | boolean>>;

function encodePart(value: JsonFields) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function googleToken(sub: string, nonce: string, audience = fixtureClient) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    sub, nonce, iss: 'https://accounts.google.com', aud: audience, iat, exp: iat + 300,
    name: sub, email: `${sub}@example.test`, email_verified: true,
  };
  const unsigned = `${encodePart({ alg: 'RS256', kid: jwk.kid })}.${encodePart(claims)}`;
  return `${unsigned}.${sign('sha256', Buffer.from(unsigned), keys.privateKey).toString('base64url')}`;
}

const app = await makeFriendsServer(config);
const web = HttpRouter.toWebHandler(app.routes.pipe(Layer.provide(HttpServer.layerServices)), { disableLogger: true });
const listener = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (request) => web.handler(request) });
globalThis.fetch = Object.assign(async (request: RequestInfo | URL, options?: RequestInit) => {
  const url = typeof request === 'string' ? request : 'url' in request ? request.url : request.href;
  return url === 'https://www.googleapis.com/oauth2/v3/certs'
    ? Response.json({ keys: [jwk] }) : plainFetch(request, options);
}, { preconnect: plainFetch.preconnect });

function request(path: string, method: string, status: number, token?: string, payload?: JsonFields) {
  const headers = new Headers();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (payload) headers.set('content-type', 'application/json');
  return plainFetch(new URL(path, listener.url), { method, headers, body: payload && JSON.stringify(payload) }).then(async (result) => {
    equal(result.status, status, `${method} ${path}: ${result.status === status ? '' : await result.clone().text()}`);
    return result;
  });
}

async function newChallenge() {
  const response = await request('/v1/auth/challenge', 'POST', 200);
  return Schema.decodeUnknownSync(googleChallenge)(await response.json()).nonce;
}

async function logIn(name: string) {
  const nonce = await newChallenge();
  const response = await request('/v1/auth/google', 'POST', 200, undefined, { nonce, token: googleToken(name, nonce) });
  return Schema.decodeUnknownSync(appSession)(await response.json()).token;
}

async function readBoard(token: string) {
  const response = await request('/v1/leaderboard', 'GET', 200, token);
  equal(response.headers.get('cache-control'), 'no-store');
  return Schema.decodeUnknownSync(friendsBoard)(await response.json());
}

async function checkInviteLink(inviter: string, recipient: string) {
  const response = await request('/v1/friends/invite', 'POST', 200, inviter);
  const { code } = Schema.decodeUnknownSync(createdInvite)(await response.json());
  const link = new URL(friendInviteLink(code));
  equal(link.pathname, `/anki-streak/invite/${code}`);

  process.env.EXPO_PUBLIC_LEADERBOARD_URL = listener.url.origin;
  Object.defineProperty(globalThis, '__DEV__', { value: true });
  let nonce = '';
  await mock.module('expo-secure-store', () => ({
    getItemAsync: () => Promise.resolve(null),
    setItemAsync: () => Promise.resolve(),
    deleteItemAsync: () => Promise.resolve(),
  }));
  await mock.module('react-native', () => ({ AppState: { currentState: 'active' } }));
  await mock.module('react-native-nitro-google-signin', () => ({
    GoogleOneTapSignIn: {
      configure(input: { nonce: string }) { nonce = input.nonce; },
      presentExplicitSignIn: () => Promise.resolve({ type: 'success', data: { idToken: googleToken('carol', nonce) } }),
    },
    GoogleSignInError: Error,
    isCancelledResponse: () => false,
    isSuccessResponse: () => true,
  }));
  await mock.module('../src/widgetRefresh', () => ({
    refreshWidget: () => Promise.resolve(null),
    widgetRefreshActor: {
      subscribe: () => ({ unsubscribe() {} }),
      getSnapshot: () => ({ context: { check: null } }),
    },
  }));
  const { friendsMachine } = await import('../src/friendsMachine');
  const actor = createActor(friendsMachine).start();
  try {
    actor.send({ type: 'invite.open', code });
    await waitFor(actor, (state) => state.matches('idle'), { timeout: 3000 });
    actor.send({ type: 'run', command: { kind: 'signIn' } });
    await waitFor(actor, (state) => state.context.preview?.code === code, { timeout: 3000 });
    equal(actor.getSnapshot().context.preview?.name, 'Alice');
    equal((await readBoard(recipient)).me?.sharing, true);
    deepEqual((await readBoard(recipient)).friends, []);
    actor.send({ type: 'run', command: { kind: 'accept', code } });
    await waitFor(actor, (state) => state.context.acceptedInvite === code, { timeout: 3000 });
    equal((await readBoard(recipient)).friends[0]?.name, 'Alice');
    equal((await readBoard(inviter)).friends[0]?.name, 'Carol');
  } finally {
    actor.stop();
  }
}

try {
  await request('/v1/leaderboard', 'GET', 401);
  const noSession = await Effect.runPromise(Effect.gen(function*() {
    const client = yield* HttpApiClient.make(FriendsApi, { baseUrl: listener.url });
    return yield* Effect.result(client.friends.board());
  }).pipe(Effect.provide(FetchHttpClient.layer)));
  equal(noSession._tag === 'Failure' && '_tag' in noSession.failure && noSession.failure._tag, 'Unauthorized');

  const wrongNonce = await newChallenge();
  await request('/v1/auth/google', 'POST', 401, undefined, { nonce: wrongNonce, token: googleToken('alice', 'wrong') });
  await request('/v1/auth/google', 'POST', 401, undefined, { nonce: wrongNonce, token: googleToken('alice', wrongNonce) });
  const wrongAudience = await newChallenge();
  await request('/v1/auth/google', 'POST', 401, undefined, {
    nonce: wrongAudience, token: googleToken('alice', wrongAudience, 'another-client'),
  });

  const alice = await logIn('alice');
  const bob = await logIn('bob');
  const carol = await logIn('carol');
  for (const [name, token] of [['Alice', alice], ['Bob', bob], ['Carol', carol]] as const) {
    await request('/v1/profile', 'PUT', 200, token, { name, sharing: name !== 'Carol' });
  }
  const now = Date.now();
  await request('/v1/streak', 'PUT', 204, alice, { streak: 9, observedAt: now - 1000 });
  await request('/v1/streak', 'PUT', 204, bob, { streak: 4, observedAt: now - 1000 });
  const created = await request('/v1/friends/invite', 'POST', 200, alice);
  const { code } = Schema.decodeUnknownSync(createdInvite)(await created.json());
  await request('/v1/friends/preview', 'POST', 404, alice, { code });
  const preview = await request('/v1/friends/preview', 'POST', 200, bob, { code });
  equal(Schema.decodeUnknownSync(invitePreview)(await preview.json()).name, 'Alice');
  deepEqual((await readBoard(bob)).friends, []);

  await request('/v1/friends/accept', 'POST', 200, bob, { code });
  await request('/v1/friends/accept', 'POST', 200, bob, { code });
  await request('/v1/friends/accept', 'POST', 404, carol, { code });
  deepEqual((await readBoard(carol)).friends, []);

  const bobRow = (await readBoard(alice)).friends[0];
  ok(bobRow);
  equal(bobRow.report?.streak, 4);
  equal((await readBoard(bob)).friends[0]?.report?.streak, 9);
  await request('/v1/streak', 'PUT', 204, bob, { streak: 0, observedAt: now });
  await request('/v1/streak', 'PUT', 204, bob, { streak: 15, observedAt: now - 1 });
  equal((await readBoard(alice)).friends[0]?.report?.streak, 0);

  await request('/v1/profile', 'PUT', 200, bob, { name: 'Bob', sharing: false });
  await request('/v1/streak', 'PUT', 204, bob, { streak: 3, observedAt: now + 1 });
  equal((await readBoard(alice)).friends[0]?.report, null);
  await request(`/v1/friends/${bobRow.id}`, 'DELETE', 200, alice);
  await request('/v1/friends/accept', 'POST', 404, bob, { code });
  deepEqual((await readBoard(bob)).friends, []);

  const again = await request('/v1/friends/invite', 'POST', 200, alice);
  await request('/v1/friends/accept', 'POST', 200, bob, Schema.decodeUnknownSync(createdInvite)(await again.json()));
  await request('/v1/account', 'DELETE', 204, bob);
  await request('/v1/leaderboard', 'GET', 401, bob);
  deepEqual((await readBoard(alice)).friends, []);
  await checkInviteLink(alice, carol);
  await request('/v1/auth/sign-out', 'POST', 204, alice);
  await request('/v1/leaderboard', 'GET', 401, alice);
  console.log('Google test-token sign-in, invite links and confirmation, sharing on upgrade, private rankings, invite retries, removal, and deletion passed');
} finally {
  globalThis.fetch = plainFetch;
  await listener.stop(true);
  await web.dispose();
  await app.close();
}
