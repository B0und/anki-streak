// @effect-diagnostics unstableApiUsage:off -- This journey exercises the same pinned HttpApi client and server as production.
import { deepEqual, equal, ok } from 'node:assert/strict';

import { Effect, Schema } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { HttpApiClient } from 'effect/http-api';

import { FriendsApi } from '../friendsApi';
import { agentProtocolVersion, agentRoutes, agentSessionHeader, agentSessionId } from '../../src/agentProtocol';
import { appSession, createdInvite, friendInviteLink, friendsBoard, googleChallenge, invitePreview } from '../../src/friendsProtocol';
import { createFriendsBackend, fixtureGoogleToken, installGoogleFixtureFetch } from './backend';

const plainFetch = globalThis.fetch;
const googleToken = fixtureGoogleToken;
const restoreFetch = installGoogleFixtureFetch();
const backend = await createFriendsBackend('http://localhost:3000');
const listener = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (request) => backend.handler(request) });
type JsonFields = Readonly<Record<string, string | number | boolean | { streak: number; observedAt: number }>>;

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

function closePhone(token: string, sessionId: string) {
  return plainFetch(new URL(agentRoutes.session, listener.url), {
    method: 'DELETE', headers: { authorization: `Bearer ${token}`, [agentSessionHeader]: sessionId },
  });
}

async function checkReconnect(login: string) {
  const secondLogin = await logIn('alice');
  const session = Schema.Struct({ sessionId: agentSessionId, code: Schema.NonEmptyString });
  const legacy = { version: 1, device: 'android' };
  const current = { ...legacy, version: agentProtocolVersion, images: true };
  const first = await request(agentRoutes.connect, 'POST', 200, login, legacy);
  const previous = Schema.decodeUnknownSync(session)(await first.json());
  await request(agentRoutes.connect, 'POST', 409, secondLogin, current);
  const again = await request(agentRoutes.connect, 'POST', 200, login, current);
  const replacement = Schema.decodeUnknownSync(session)(await again.json());
  ok(previous.sessionId !== replacement.sessionId && previous.code !== replacement.code);
  equal((await closePhone(login, previous.sessionId)).status, 410);
  equal((await closePhone(secondLogin, replacement.sessionId)).status, 410);
  equal((await closePhone(login, replacement.sessionId)).status, 204);
}

async function checkInviteLink(inviter: string, recipient: string) {
  const response = await request('/v1/friends/invite', 'POST', 200, inviter);
  const { code } = Schema.decodeUnknownSync(createdInvite)(await response.json());
  const link = new URL(friendInviteLink(code));
  equal(link.pathname, `/anki-streak/invite/${code}`);

  const preview = await request('/v1/friends/preview', 'POST', 200, recipient, { code });
  equal(Schema.decodeUnknownSync(invitePreview)(await preview.json()).name, 'Alice');
  await request('/v1/friends/accept', 'POST', 200, recipient, { code });
  equal((await readBoard(recipient)).friends[0]?.name, 'Alice');
  equal((await readBoard(inviter)).friends[0]?.name, 'Carol');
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
  await checkReconnect(alice);
  const bob = await logIn('bob');
  const carol = await logIn('carol');
  const now = Date.now();
  const aliceProfile = { name: 'Alice', sharing: true };
  const report = { streak: 9, observedAt: now - 1000 };
  const createdProfile = await request('/v1/profile', 'PUT', 200, alice, { ...aliceProfile, report });
  deepEqual(Schema.decodeUnknownSync(friendsBoard)(await createdProfile.json()).me?.report, report);
  for (const observedAt of [now - 2000, now + 600_000]) {
    const saved = await request('/v1/profile', 'PUT', 200, alice, {
      ...aliceProfile, report: { streak: 17, observedAt },
    });
    deepEqual(Schema.decodeUnknownSync(friendsBoard)(await saved.json()).me?.report, report);
  }
  await request('/v1/profile', 'PUT', 200, bob, { name: 'Bob', sharing: true });
  await request('/v1/profile', 'PUT', 200, carol, { name: 'Carol', sharing: false, report });
  equal((await readBoard(carol)).me?.report, null);
  await request('/v1/streak', 'PUT', 204, bob, { streak: 4, observedAt: now - 1000 });
  const created = await request('/v1/friends/invite', 'POST', 200, alice);
  const { code } = Schema.decodeUnknownSync(createdInvite)(await created.json());
  await request('/v1/friends/preview', 'POST', 404, alice, { code });
  const preview = await request('/v1/friends/preview', 'POST', 200, bob, { code });
  equal(Schema.decodeUnknownSync(invitePreview)(await preview.json()).name, 'Alice');
  deepEqual((await readBoard(bob)).friends, []);

  await request('/v1/friends/accept', 'POST', 200, bob, { code });
  await request('/v1/friends/accept', 'POST', 200, bob, { code });
  const lookup = { code, includeAccepted: true };
  await request('/v1/friends/preview', 'POST', 404, bob, { code });
  const accepted = await request('/v1/friends/preview', 'POST', 200, bob, lookup);
  deepEqual(Schema.decodeUnknownSync(friendsBoard)(await accepted.json()).friends, (await readBoard(bob)).friends);
  await request('/v1/friends/preview', 'POST', 404, carol, lookup);
  await request('/v1/friends/preview', 'POST', 404, alice, lookup);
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
  await request('/v1/friends/preview', 'POST', 404, bob, lookup);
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
  process.stdout.write('Google test-token sign-in, invite links and confirmation, private rankings, invite retries, removal, and deletion passed\n');
} finally {
  restoreFetch();
  await listener.stop(true);
  await backend.close();
}
