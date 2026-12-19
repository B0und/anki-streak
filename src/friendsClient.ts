import { Effect, Schema } from 'effect';
import type { Activity } from '../native-shell/state';
import { createdInvite, friendInviteLink, friendsBoard, invitePreview, profileUpdate, streakReport, userId } from './friendsProtocol';

const failure = Schema.Struct({ failure: Schema.String, signedIn: Schema.optionalKey(Schema.Boolean) });
const signedOut = Schema.Struct({ signedOut: Schema.Literal(true) });
const cancelled = Schema.Struct({ cancelled: Schema.Literal(true) });
const response = Schema.Union([failure, signedOut, cancelled, friendsBoard, createdInvite, invitePreview, Schema.Struct({ ok: Schema.Literal(true) })]);
export type FriendsReply = typeof response.Type;
type Transport = (id: string, value?: object) => Promise<FriendsReply>;

function request(call: Transport, id: string, value?: object) {
  return Effect.tryPromise(() => call(id, value)).pipe(Effect.flatMap(Schema.decodeUnknownEffect(response)));
}

const report = Effect.fnUntraced(function*(call: Transport, activity: Activity) {
  if (activity.kind !== 'ready' || !activity.clock) return;
  const payload = yield* Schema.decodeUnknownEffect(streakReport)({
    streak: activity.streak, observedAt: activity.clock.at,
  });
  const result = yield* request(call, 'report', payload);
  return 'signedOut' in result ? result : undefined;
});

export function reportActivity(call: Transport, activity: Activity) {
  return Effect.runPromise(report(call, activity).pipe(Effect.catch(() => Effect.succeed(undefined))));
}

const operation = Effect.fnUntraced(function*(call: Transport, id: string, value: string, activity: Activity) {
  switch (id) {
    case 'signin':
    case 'profile': {
      const payload = id === 'profile'
        ? yield* Schema.decodeUnknownEffect(profileUpdate)({ name: value.trim(), sharing: true })
        : undefined;
      const result = yield* request(call, id, payload);
      if ('failure' in result || 'cancelled' in result || 'signedOut' in result) return result;
      const expired = yield* report(call, activity).pipe(Effect.catch(() => Effect.succeed(undefined)));
      if (expired) return expired;
      return yield* request(call, 'load').pipe(Effect.catch(() => Effect.succeed({ signedIn: true, failure: 'friendsUnavailable' })));
    }
    case 'preview':
    case 'accept': {
      const payload = yield* Schema.decodeUnknownEffect(createdInvite)({ code: value });
      return yield* request(call, id, payload);
    }
    case 'remove':
      return yield* request(call, id, { id: yield* Schema.decodeUnknownEffect(userId)(value) });
    case 'signout':
    case 'delete':
    case 'invite':
    case 'load':
      return yield* request(call, id);
    default:
      return yield* Effect.fail('Unknown Friends operation');
  }
});

export function runFriends(call: Transport, id: string, value: string, activity: Activity) {
  return Effect.runPromise(operation(call, id, value, activity));
}
export { friendInviteLink };
