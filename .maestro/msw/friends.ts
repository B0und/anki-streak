import { http, HttpResponse } from 'msw/http';

type Identity = 'alice' | 'bob' | 'carol';
type Profile = { name: string; sharing: boolean; streak?: number; observedAt?: number };
type Invite = { issuer: Identity; redeemedBy?: Identity };
type RequestBody = { subject?: unknown; name?: unknown; sharing?: unknown; streak?: unknown; observedAt?: unknown; code?: unknown };

const identities: readonly Identity[] = ['alice', 'bob', 'carol'];
const inviteCode = (subject: Identity) => `fixture-${subject}-invite`.padEnd(22, '0');
const unauthorized = () => HttpResponse.json({ error: 'Unauthorized' }, { status: 401 });
const isBody = (value: unknown): value is RequestBody =>
  typeof value === 'object' && value !== null;

export function friendsHandlers() {
  const state = {
    active: 'alice' as Identity,
    sessions: new Map<string, Identity>(),
    profiles: new Map<Identity, Profile>(),
    invites: new Map<string, Invite>(),
    friends: new Map<Identity, Set<Identity>>(),
  };

  function authenticated(request: Request) {
    const header = request.headers.get('authorization');
    if (!header?.startsWith('Bearer ')) return undefined;
    return state.sessions.get(header.slice('Bearer '.length));
  }

  function report(profile: Profile | undefined) {
    return profile?.sharing && profile.streak !== undefined && profile.observedAt !== undefined
      ? { streak: profile.streak, observedAt: profile.observedAt } : null;
  }

  function board(subject: Identity) {
    const mine = state.profiles.get(subject);
    const friends = [...(state.friends.get(subject) ?? [])].flatMap((id) => {
      const profile = state.profiles.get(id);
      return profile ? [{ id, name: profile.name, report: report(profile) }] : [];
    });
    return {
      asOf: 1_700_000_000_000,
      me: mine ? { name: mine.name, sharing: mine.sharing, report: report(mine) } : null,
      friends,
    };
  }

  function addFriend(first: Identity, second: Identity) {
    for (const [owner, peer] of [[first, second], [second, first]] as const) {
      const peers = state.friends.get(owner) ?? new Set<Identity>();
      peers.add(peer);
      state.friends.set(owner, peers);
    }
  }

  function removeFriend(first: Identity, second: Identity) {
    state.friends.get(first)?.delete(second);
    state.friends.get(second)?.delete(first);
  }

  function clearSessions(subject: Identity) {
    for (const [token, owner] of state.sessions) {
      if (owner === subject) state.sessions.delete(token);
    }
  }

  return [
    http.get('/fixture/health', () => HttpResponse.json({ fixture: true })),
    http.post('/fixture/identity', async ({ request }) => {
      const body: unknown = await request.json();
      const subject = isBody(body) ? identities.find((id) => id === body.subject) : undefined;
      if (!subject) return HttpResponse.json({ error: 'Invalid subject' }, { status: 400 });
      state.active = subject;
      return HttpResponse.json({ subject });
    }),
    http.post('/v1/auth/challenge', () => HttpResponse.json({
      nonce: 'fixture-nonce',
      webClientId: 'fixture.apps.googleusercontent.com',
    })),
    http.post('/v1/auth/google', () => {
      const token = `fixture-session-${state.active}`;
      state.sessions.set(token, state.active);
      return HttpResponse.json({ token });
    }),
    http.post('/v1/auth/sign-out', ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      clearSessions(subject);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/v1/account', ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      state.profiles.delete(subject);
      state.friends.delete(subject);
      for (const peers of state.friends.values()) peers.delete(subject);
      for (const [code, invite] of state.invites) {
        if (invite.issuer === subject || invite.redeemedBy === subject) state.invites.delete(code);
      }
      clearSessions(subject);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/v1/leaderboard', ({ request }) => {
      const subject = authenticated(request);
      return subject ? HttpResponse.json(board(subject)) : unauthorized();
    }),
    http.put('/v1/profile', async ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      const body: unknown = await request.json();
      if (!isBody(body)) return HttpResponse.json({ error: 'Invalid profile' }, { status: 400 });
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 40) return HttpResponse.json({ error: 'Invalid profile' }, { status: 400 });
      const sharing = body.sharing === true;
      const previous = state.profiles.get(subject);
      const profile: Profile = { name, sharing };
      if (sharing && previous?.streak !== undefined && previous.observedAt !== undefined) {
        profile.streak = previous.streak;
        profile.observedAt = previous.observedAt;
      }
      state.profiles.set(subject, profile);
      return HttpResponse.json(board(subject));
    }),
    http.put('/v1/streak', async ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      const body: unknown = await request.json();
      const profile = state.profiles.get(subject);
      if (profile?.sharing && isBody(body) && typeof body.streak === 'number' && typeof body.observedAt === 'number') {
        profile.streak = body.streak;
        profile.observedAt = body.observedAt;
      }
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/v1/friends/invite', ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      if (!state.profiles.has(subject)) return HttpResponse.json({ error: 'Profile required' }, { status: 409 });
      const code = inviteCode(subject);
      state.invites.set(code, { issuer: subject });
      return HttpResponse.json({ code });
    }),
    http.post('/v1/friends/preview', async ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      const body: unknown = await request.json();
      const code = isBody(body) && typeof body.code === 'string' ? body.code : undefined;
      const invite = code ? state.invites.get(code) : undefined;
      const issuer = invite && invite.issuer !== subject && !invite.redeemedBy
        ? state.profiles.get(invite.issuer) : undefined;
      if (!issuer) return HttpResponse.json({ error: 'Not found' }, { status: 404 });
      return HttpResponse.json({ name: issuer.name });
    }),
    http.post('/v1/friends/accept', async ({ request }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      if (!state.profiles.has(subject)) return HttpResponse.json({ error: 'Profile required' }, { status: 409 });
      const body: unknown = await request.json();
      const code = isBody(body) && typeof body.code === 'string' ? body.code : undefined;
      const invite = code ? state.invites.get(code) : undefined;
      if (!invite || invite.issuer === subject || (invite.redeemedBy && invite.redeemedBy !== subject)) {
        return HttpResponse.json({ error: 'Not found' }, { status: 404 });
      }
      invite.redeemedBy = subject;
      addFriend(subject, invite.issuer);
      return HttpResponse.json(board(subject));
    }),
    http.delete('/v1/friends/:id', ({ request, params }) => {
      const subject = authenticated(request);
      if (!subject) return unauthorized();
      const other = identities.find((id) => id === params.id);
      if (other) removeFriend(subject, other);
      return HttpResponse.json(board(subject));
    }),
  ];
}
