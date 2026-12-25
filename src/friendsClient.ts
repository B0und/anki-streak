import { Clock, Effect, Option, Schema } from 'effect';
import type { Activity } from '../native-shell/state';
import {
  createdInvite,
  friendCode,
  friendInviteLink,
  friendsBoard,
  friendsRoutes,
  googleChallenge,
  invitePreview,
  inviteStatus,
  profileUpdate,
  streakReport,
  userId,
} from './friendsProtocol';
import { send, TransportFailure, type Method, type Transport, type TransportReply } from './transport';

const inviteHost = 'calendar.unbound-dev.com';
const invitePath = '/anki-streak/invite/';
export function inviteCodeFromLink(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  let candidate: string;
  if (url.protocol === 'https:') {
    if (url.hostname !== inviteHost || !url.pathname.startsWith(invitePath)) return null;
    candidate = url.pathname.slice(invitePath.length);
    if (!candidate || candidate.includes('/')) return null;
  } else if (url.protocol === 'ankistreak:') {
    candidate = url.pathname.split('/').at(-1) ?? '';
  } else {
    return null;
  }
  return Option.getOrNull(Schema.decodeUnknownOption(friendCode)(candidate));
}

const failure = Schema.Struct({ failure: Schema.String, signedIn: Schema.optionalKey(Schema.Boolean) });
const signedOut = Schema.Struct({ signedOut: Schema.Literal(true), expired: Schema.optionalKey(Schema.Literal(true)) });
const cancelled = Schema.Struct({ cancelled: Schema.Literal(true) });
const ok = Schema.Struct({ ok: Schema.Literal(true) });
const response = Schema.Union([failure, signedOut, cancelled, friendsBoard, createdInvite, invitePreview, ok]);
export type FriendsReply = typeof response.Type;

/** Native replies. Credential prompts and token storage stay inside the Android adapter. */
const account = Schema.Struct({ signedIn: Schema.Boolean });
const credential = Schema.Union([ok, cancelled, Schema.Struct({ failure: Schema.Literals(['noAccount', 'noProvider']) })]);
const exchange = Schema.Struct({ status: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 599 })), stored: Schema.Boolean });

const unavailable: FriendsReply = { failure: 'friendsUnavailable' };
const clear = (call: Transport) => host(call, 'clear', Schema.Unknown).pipe(Effect.as({ signedOut: true } as const));

function host<S extends Schema.ConstraintDecoder<unknown>>(call: Transport, id: string, schema: S, value?: object) {
  return Effect.tryPromise({
    try: () => call(id, value),
    catch: (cause) => new TransportFailure({ message: `Host call ${id} failed: ${String(cause)}` }),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)));
}

type Fetched<S extends Schema.ConstraintDecoder<unknown>> = { readonly body: S['Type'] } | { readonly failure: FriendsReply };

function failureFor(reply: TransportReply, path: string): FriendsReply {
  if (reply.status === 401) return { signedOut: true, expired: true };
  if (reply.status === 429) return { failure: 'rateLimited' };
  if (reply.status === 409 && path === friendsRoutes.deleteAccount) return { failure: 'deleteFailed' };
  if (path.startsWith('/v1/friends/') && (reply.status === 404 || reply.status === 409)) {
    return { failure: 'invalidCode' };
  }
  return unavailable;
}

function read<S extends Schema.ConstraintDecoder<unknown>>(
  call: Transport,
  method: Method,
  path: string,
  schema: S,
  body?: unknown,
): Effect.Effect<Fetched<S>, TransportFailure> {
  return Effect.gen(function*() {
    const reply = yield* send(call, { method, path, body });
    if (reply.status < 200 || reply.status > 299) return { failure: failureFor(reply, path) };
    const text = reply.body === null || reply.body.trim() === '' ? '{}' : reply.body;
    const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(schema))(text);
    return Option.isNone(decoded) ? { failure: unavailable } : { body: decoded.value };
  });
}

function write(
  call: Transport,
  method: Method,
  path: string,
  body?: unknown,
): Effect.Effect<FriendsReply, TransportFailure> {
  return send(call, { method, path, body }).pipe(
    Effect.map((reply) =>
      reply.status >= 200 && reply.status <= 299 ? { ok: true } : failureFor(reply, path),
    ),
  );
}

const currentReport = Effect.fnUntraced(function*(activity: Activity) {
  if (activity.kind !== 'ready' || !activity.clock) return undefined;
  const now = yield* Clock.currentTimeMillis;
  const { offset } = activity.clock;
  const hour = (at: number) => Math.floor((at + offset) / 3_600_000);
  if (hour(now) !== hour(activity.clock.at)) return undefined;
  return Option.getOrUndefined(Schema.decodeUnknownOption(streakReport)({
    streak: activity.streak, observedAt: activity.clock.at,
  }));
});

const report = Effect.fn('FriendsClient.report')(function*(call: Transport, activity: Activity) {
  const payload = yield* currentReport(activity);
  if (!payload) return undefined;
  const written = yield* write(call, 'PUT', friendsRoutes.report, payload);
  return 'signedOut' in written ? written : undefined;
});

/** Sign-in stays successful even when the board read afterwards fails. */
const afterSignIn = Effect.fnUntraced(function*(call: Transport, activity: Activity) {
  const expired = yield* reportActivity(call, activity);
  if (expired) return expired;
  const board = yield* read(call, 'GET', friendsRoutes.board, friendsBoard).pipe(
    Effect.catchTag('TransportFailure', () => Effect.succeed<Fetched<typeof friendsBoard>>({ failure: unavailable })),
  );
  if ('body' in board) return board.body;
  return 'signedOut' in board.failure ? board.failure : { signedIn: true, failure: 'friendsUnavailable' } as const;
});

const signin = Effect.fn('FriendsClient.signin')(function*(call: Transport, activity: Activity) {
  const challenge = yield* read(call, 'POST', friendsRoutes.challenge, googleChallenge);
  if ('failure' in challenge) return challenge.failure;
  const prompt = yield* host(call, 'credential', credential, {
    nonce: challenge.body.nonce,
    webClientId: challenge.body.webClientId,
  });
  if ('cancelled' in prompt) return { cancelled: true } as const;
  if ('failure' in prompt) return { failure: prompt.failure === 'noAccount' ? 'noGoogleAccount' : 'noGoogleProvider' };
  const exchanged = yield* host(call, 'exchange', exchange, {
    nonce: challenge.body.nonce,
  });
  if (exchanged.status === 429) return { failure: 'rateLimited' };
  if (exchanged.status < 200 || exchanged.status > 299 || !exchanged.stored) return { failure: 'friendsUnavailable' };
  return yield* afterSignIn(call, activity);
});

const lookupInvite = Effect.fn('FriendsClient.lookupInvite')(function*(call: Transport, code: string) {
  const preview = yield* read(call, 'POST', friendsRoutes.preview, inviteStatus, { code, includeAccepted: true });
  return 'failure' in preview ? preview.failure : preview.body;
});

const operation = Effect.fn('FriendsClient.operation')(function*(call: Transport, id: string, value: string, activity: Activity) {
  switch (id) {
    case 'signin':
      return yield* signin(call, activity);
    case 'profile': {
      const current = yield* currentReport(activity);
      const payload = yield* Schema.decodeUnknownEffect(profileUpdate)({
        name: value.trim(), sharing: true, ...(current && { report: current }),
      });
      const saved = yield* read(call, 'PUT', friendsRoutes.profile, friendsBoard, payload);
      return 'failure' in saved ? saved.failure : saved.body;
    }
    case 'preview': {
      const { code } = yield* Schema.decodeUnknownEffect(createdInvite)({ code: value });
      return yield* lookupInvite(call, code);
    }
    case 'accept': {
      const payload = yield* Schema.decodeUnknownEffect(createdInvite)({ code: value });
      const accepted = yield* read(call, 'POST', friendsRoutes.accept, friendsBoard, payload).pipe(
        Effect.catchTag('TransportFailure', () => Effect.succeed({ failure: unavailable })),
      );
      if ('body' in accepted) return accepted.body;
      const reason = accepted.failure;
      if (!('failure' in reason) || reason.failure !== 'friendsUnavailable') return reason;
      const status = yield* lookupInvite(call, payload.code);
      return 'name' in status ? reason : status;
    }
    case 'remove': {
      const friend = yield* Schema.decodeUnknownEffect(userId)(value);
      const path = friendsRoutes.remove.replace(':id', encodeURIComponent(friend));
      const removed = yield* read(call, 'DELETE', path, friendsBoard);
      return 'failure' in removed ? removed.failure : removed.body;
    }
    case 'signout': {
      const result = yield* write(call, 'POST', friendsRoutes.signOut).pipe(Effect.catchTag('TransportFailure', () => Effect.succeed(unavailable)));
      if ('signedOut' in result) return result;
      if (!('ok' in result)) return { failure: 'signoutFailed' } as const;
      return yield* clear(call);
    }
    case 'forget':
      return yield* clear(call);
    case 'delete': {
      const deleted = yield* write(call, 'DELETE', friendsRoutes.deleteAccount).pipe(Effect.catchTag('TransportFailure', () => Effect.succeed(unavailable)));
      if ('failure' in deleted && deleted.failure === 'friendsUnavailable') return { failure: 'deleteUnconfirmed' } as const;
      if (!('ok' in deleted)) return deleted;
      return yield* clear(call);
    }
    case 'invite': {
      const invited = yield* read(call, 'POST', friendsRoutes.invite, createdInvite);
      return 'failure' in invited ? invited.failure : invited.body;
    }
    case 'load': {
      const board = yield* read(call, 'GET', friendsRoutes.board, friendsBoard);
      return 'failure' in board ? board.failure : board.body;
    }
    default:
      return yield* Effect.fail('Unknown Friends operation');
  }
});

/** Transport failures keep the account state the native adapter reports. */
const recover = Effect.fn('FriendsClient.recover')(function*(call: Transport, id: string, failureReason: TransportFailure) {
  const status = yield* host(call, 'status', account).pipe(
    Effect.catch((error) => Effect.as(Effect.logWarning('Account status unavailable', { reason: error._tag }), undefined)),
  );
  if (!status) return unavailable;
  if (status.signedIn) {
    return id === 'signin' ? { signedIn: true, failure: 'friendsUnavailable' } as const : unavailable;
  }
  if (id !== 'signin') return { signedOut: true } as const;
  return yield* Effect.fail(failureReason);
});

export function runFriends(call: Transport, id: string, value: string, activity: Activity) {
  return operation(call, id, value, activity).pipe(
    Effect.catchTag('TransportFailure', (error) => recover(call, id, error)),
  );
}

export function reportActivity(call: Transport, activity: Activity) {
  return report(call, activity).pipe(
    Effect.catchTag('TransportFailure', () => Effect.as(Effect.logDebug('Activity report unavailable'), undefined)),
  );
}

export { agentRequest } from './transport';
export { friendInviteLink };
