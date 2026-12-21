// Local E2E-only Friends backend: the real Effect HttpApi and Better Auth with disposable SQLite and synthetic Google tokens.
import { Option, Predicate, Schema } from 'effect';
import { getResponse, http, HttpResponse } from 'msw';

import { connectHarness } from './agent';
import { agentRoutes } from '../../src/agentProtocol';
import { appSession, createdInvite, friendsRoutes } from '../../src/friendsProtocol';
import {
  createFriendsBackend, fixtureGoogleToken, fixtureIdentities, installGoogleFixtureFetch, type FixtureIdentity,
} from './backend';

const portText = process.env.FRIENDS_E2E_PORT ?? '8787';
if (!/^[0-9]+$/.test(portText)) throw new Error('FRIENDS_E2E_PORT must be a port number');
const port = Number(portText);
const origin = `http://127.0.0.1:${port}`;
const restoreFetch = installGoogleFixtureFetch();

let idlePolls = 0;
const failures = [
  'board-unavailable', 'signout-unavailable', 'deletion-unavailable', 'lose-acceptance', 'lose-connect', 'lose-signout', 'expire-poll',
] as const;
let nextFailure: typeof failures[number] | undefined;
let harness: Awaited<ReturnType<typeof connectHarness>> | undefined;
let backend = await createFriendsBackend(origin);
let activeIdentity: FixtureIdentity = 'alice';
const sessionIdentities = new Map<string, FixtureIdentity>();
const invites = new Map<FixtureIdentity, string>();
const signInPayload = Schema.Struct({ nonce: Schema.String, token: Schema.String });

function forwardHeaders(headers: Headers) {
  const copy = new Headers(headers);
  copy.delete('content-length');
  return copy;
}

function sessionSubject(request: Request) {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return undefined;
  return sessionIdentities.get(header.slice('Bearer '.length));
}

async function handleApi(request: Request) {
  const { pathname } = new URL(request.url);
  if (nextFailure === 'expire-poll' && pathname === agentRoutes.next) {
    nextFailure = undefined;
    const expired = await backend.handler(new Request(new URL(friendsRoutes.signOut, origin), {
      method: 'POST', headers: { authorization: request.headers.get('authorization') ?? '' },
    }));
    if (!expired.ok) throw new Error('Could not expire disposable account');
  }
  if (
    (nextFailure === 'board-unavailable' && pathname === friendsRoutes.board) ||
    (nextFailure === 'signout-unavailable' && pathname === friendsRoutes.signOut) ||
    (nextFailure === 'deletion-unavailable' && pathname === friendsRoutes.deleteAccount)
  ) {
    nextFailure = undefined;
    const unavailable = http.all(request.url, () => new HttpResponse(null, { status: 503 }));
    return await getResponse([unavailable], request) ?? new Response(null, { status: 500 });
  }
  if (pathname === '/v1/auth/google' && request.method === 'POST') {
    const body = await request.text();
    const payload = Schema.decodeUnknownOption(Schema.fromJsonString(signInPayload))(body);
    if (Option.isNone(payload) || payload.value.token !== 'fixture') {
      return backend.handler(new Request(request.url, {
        method: request.method, headers: forwardHeaders(request.headers), body,
      }));
    }
    const identity = activeIdentity;
    const token = fixtureGoogleToken(identity, payload.value.nonce);
    const response = await backend.handler(new Request(request.url, {
      method: request.method,
      headers: forwardHeaders(request.headers),
      body: JSON.stringify({ ...payload.value, token }),
    }));
    if (response.ok) {
      const session = Schema.decodeUnknownOption(appSession)(await response.clone().json());
      if (Option.isSome(session)) sessionIdentities.set(session.value.token, identity);
    }
    return response;
  }
  if (pathname === '/v1/friends/invite' && request.method === 'POST') {
    const identity = sessionSubject(request);
    const response = await backend.handler(request);
    if (response.ok && identity) {
      const invite = Schema.decodeUnknownOption(createdInvite)(await response.clone().json());
      if (Option.isSome(invite)) invites.set(identity, invite.value.code);
    }
    return response;
  }
  if (
    (nextFailure === 'lose-acceptance' && pathname === friendsRoutes.accept) ||
    (nextFailure === 'lose-signout' && pathname === friendsRoutes.signOut) ||
    (nextFailure === 'lose-connect' && pathname === agentRoutes.connect)
  ) {
    nextFailure = undefined;
    const lost = http.post(request.url, async () => {
      const saved = await backend.handler(request);
      if (!saved.ok) throw new Error(`Expected the real ${pathname} to succeed`);
      return new HttpResponse(null, { status: 503 });
    });
    return await getResponse([lost], request.clone()) ?? new Response(null, { status: 500 });
  }
  const response = await backend.handler(request);
  if (pathname === agentRoutes.next && response.status === 204) idlePolls++;
  return response;
}

const server = Bun.serve({
  idleTimeout: 45,
  port,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/__e2e/ready' && request.method === 'GET') return Response.json({ pid: process.pid });
    if (url.pathname === '/__e2e/reset/friends' && request.method === 'POST') {
      await harness?.close();
      harness = undefined;
      const next = await createFriendsBackend(origin);
      const previous = backend;
      backend = next;
      idlePolls = 0;
      nextFailure = undefined;
      activeIdentity = 'alice';
      sessionIdentities.clear();
      invites.clear();
      await previous.close();
      return Response.json({ reset: true });
    }
    if (url.pathname === '/fixture/agent' && request.method === 'POST') {
      const action = url.searchParams.get('action');
      if (action === 'idle') {
        if (idlePolls === 0) await Bun.sleep(1000);
        return Response.json({ status: idlePolls > 0 ? 'renew' : 'waiting' });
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
      return Response.json(action === 'edit' ? await harness.edit() : await harness.status());
    }
    if (url.pathname === '/fixture/health' && request.method === 'GET') return Response.json({ fixture: true });
    const failure = failures.find((id) => url.pathname === `/fixture/${id}`);
    if (failure && request.method === 'POST') {
      nextFailure = failure;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/fixture/identity' && request.method === 'POST') {
      const body: unknown = await request.json();
      const subject = Predicate.isObject(body) ? fixtureIdentities.find((id) => id === body.subject) : undefined;
      if (!subject) return Response.json({ error: 'Invalid subject' }, { status: 400 });
      activeIdentity = subject;
      return Response.json({ subject });
    }
    if (url.pathname === '/fixture/invite' && request.method === 'GET') {
      const subject = fixtureIdentities.find((id) => id === url.searchParams.get('subject'));
      if (!subject) return Response.json({ error: 'Invalid subject' }, { status: 400 });
      const code = invites.get(subject);
      if (!code) return Response.json({ error: 'Invite not found' }, { status: 404 });
      return Response.json({ code });
    }
    return handleApi(request);
  },
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await harness?.close();
  restoreFetch();
  await server.stop(true);
  await backend.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
