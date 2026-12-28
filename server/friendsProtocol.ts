import { Schema } from 'effect';

export const displayName= Schema.Trimmed.check(Schema.isNonEmpty(), Schema.isMaxLength(40));
export const friendCode = Schema.String.check(Schema.isPattern(/^[\w-]{22}$/u));
export const friendInviteLink = (code: string) => `https://calendar.unbound-dev.com/anki-streak/invite/${encodeURIComponent(code)}`;
export const nonce = Schema.String.check(Schema.isPattern(/^[\w-]{43}$/u));
export const userId = Schema.NonEmptyString.check(Schema.isMaxLength(100));
const epochMillis = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const streakReport = Schema.Struct({
  streak: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100_000 })),
  observedAt: epochMillis,
});

const friend = Schema.Struct({
  id: userId,
  name: displayName,
  report: Schema.NullOr(streakReport),
});

export const friendsBoard = Schema.Struct({
  asOf: epochMillis,
  me: Schema.NullOr(Schema.Struct({
    name: displayName,
    sharing: Schema.Boolean,
    report: Schema.NullOr(streakReport),
  })),
  friends: Schema.Array(friend),
});

export const profileUpdate = Schema.Struct({
  name: displayName,
  sharing: Schema.Boolean,
  report: Schema.optionalKey(streakReport),
});
export const googleChallenge = Schema.Struct({ nonce, webClientId: Schema.NonEmptyString });
export const appSession = Schema.Struct({ token: Schema.NonEmptyString });
export const createdInvite = Schema.Struct({ code: friendCode });
export const invitePreview = Schema.Struct({ name: displayName });
export const inviteLookup = Schema.Struct({ code: friendCode, includeAccepted: Schema.optionalKey(Schema.Literal(true)) });
export const inviteStatus = Schema.Union([invitePreview, friendsBoard]);

export const friendsRoutes = {
  challenge: '/v1/auth/challenge',
  signIn: '/v1/auth/google',
  board: '/v1/leaderboard',
  profile: '/v1/profile',
  report: '/v1/streak',
  invite: '/v1/friends/invite',
  preview: '/v1/friends/preview',
  accept: '/v1/friends/accept',
  remove: '/v1/friends/:id',
  signOut: '/v1/auth/sign-out',
  deleteAccount: '/v1/account',
} as const;
