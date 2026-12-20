import { Context, DateTime, Effect, Layer, Schema } from 'effect';

import type { createdInvite, friendsBoard, googleChallenge, inviteLookup, inviteStatus, profileUpdate, streakReport } from '../src/friendsProtocol';
import { FriendsAuth, type FriendsAuthError } from './friendsAuth';
import { FriendsRepository, type FriendsStoreError } from './friendsStore';

type Board = typeof friendsBoard.Type;
type Report = typeof streakReport.Type;
type ProfileUpdate = typeof profileUpdate.Type;
type CreatedInvite = typeof createdInvite.Type;
type InviteLookup = typeof inviteLookup.Type;
type Challenge = typeof googleChallenge.Type;

export class RateLimitExceeded extends Schema.TaggedError<RateLimitExceeded>()('RateLimitExceeded', {}) {}
export class InvalidCredentials extends Schema.TaggedError<InvalidCredentials>()('InvalidCredentials', {}) {}
export class InvalidReport extends Schema.TaggedError<InvalidReport>()('InvalidReport', {}) {}
export class InviteConflict extends Schema.TaggedError<InviteConflict>()('InviteConflict', {}) {}
export class ProfileRequired extends Schema.TaggedError<ProfileRequired>()('ProfileRequired', {}) {}
export class InviteNotFound extends Schema.TaggedError<InviteNotFound>()('InviteNotFound', {}) {}
export class AccountDeletionConflict extends Schema.TaggedError<AccountDeletionConflict>()('AccountDeletionConflict', {}) {}

export class FriendsWorkflows extends Context.Service<FriendsWorkflows, {
  challenge(remoteKey: string): Effect.Effect<Challenge, RateLimitExceeded | FriendsStoreError>;
  signIn(
    nonce: string,
    idToken: string,
  ): Effect.Effect<{ readonly token: string }, InvalidCredentials | FriendsStoreError | FriendsAuthError>;
  board(accountId: string): Effect.Effect<Board, FriendsStoreError>;
  updateProfile(accountId: string, update: ProfileUpdate): Effect.Effect<Board, FriendsStoreError>;
  report(accountId: string, report: Report): Effect.Effect<void, InvalidReport | FriendsStoreError>;
  createInvite(accountId: string): Effect.Effect<CreatedInvite, RateLimitExceeded | InviteConflict | FriendsStoreError>;
  previewInvite(
    accountId: string,
    lookup: InviteLookup,
  ): Effect.Effect<typeof inviteStatus.Type, RateLimitExceeded | InviteNotFound | FriendsStoreError>;
  acceptInvite(
    accountId: string,
    code: string,
  ): Effect.Effect<Board, RateLimitExceeded | InviteNotFound | ProfileRequired | FriendsStoreError>;
  removeFriend(accountId: string, friendId: string): Effect.Effect<Board, FriendsStoreError>;
  signOut(token: string): Effect.Effect<void, FriendsAuthError>;
  deleteAccount(token: string): Effect.Effect<void, AccountDeletionConflict | FriendsAuthError>;
}>()('anki-streak/FriendsWorkflows') {}

const validReportTime = (payload: Report, now: number) => payload.observedAt <= now + 5 * 60_000;

function permit(limit: number) {
  const calls = new Map<string, number>();
  let windowEnd = 0;
  return (key: string, now: number) => {
    if (now >= windowEnd) {
      windowEnd = now + 60_000;
      calls.clear();
    }
    const count = calls.get(key) ?? 0;
    if (count >= limit) return false;
    calls.set(key, count + 1);
    return true;
  };
}

export function makeFriendsWorkflowsLayer(config: { googleClientId: string }) {
  return Layer.effect(
    FriendsWorkflows,
    Effect.gen(function*() {
      const repository = yield* FriendsRepository;
      const auth = yield* FriendsAuth;
      const allowChallenge = permit(30);
      const allowInvite = permit(30);
      const currentTime = Effect.map(DateTime.now, DateTime.toEpochMillis);

      const challenge = Effect.fnUntraced(function*(remoteKey: string) {
        const now = yield* currentTime;
        if (!allowChallenge(remoteKey, now)) return yield* new RateLimitExceeded();
        const nonce = yield* repository.issueNonce(now);
        return { nonce, webClientId: config.googleClientId };
      });

      const signIn = Effect.fnUntraced(function*(nonce: string, idToken: string) {
        const now = yield* currentTime;
        const consumed = yield* repository.consumeNonce(nonce, now);
        if (!consumed) return yield* new InvalidCredentials();
        const token = yield* auth.signInWithGoogle(idToken, nonce);
        if (!token) return yield* new InvalidCredentials();
        return { token };
      });

      const board = Effect.fnUntraced(function*(accountId: string) {
        const now = yield* currentTime;
        return yield* repository.board(accountId, now);
      });

      const updateProfile = Effect.fnUntraced(function*(accountId: string, update: ProfileUpdate) {
        const now = yield* currentTime;
        const current = update.sharing && update.report && validReportTime(update.report, now) ? update.report : undefined;
        yield* repository.profile(accountId, update.name, update.sharing, current);
        return yield* repository.board(accountId, now);
      });

      const report = Effect.fnUntraced(function*(accountId: string, payload: Report) {
        const now = yield* currentTime;
        if (!validReportTime(payload, now)) return yield* new InvalidReport();
        yield* repository.report(accountId, payload);
      });

      const createInvite = Effect.fnUntraced(function*(accountId: string) {
        const now = yield* currentTime;
        if (!allowInvite(accountId, now)) return yield* new RateLimitExceeded();
        const invite = yield* repository.invite(accountId, now);
        if (!invite) return yield* new InviteConflict();
        return invite;
      });

      const previewInvite = Effect.fnUntraced(function*(accountId: string, { code, includeAccepted }: InviteLookup) {
        const now = yield* currentTime;
        if (!allowInvite(accountId, now)) return yield* new RateLimitExceeded();
        const invite = yield* repository.preview(accountId, code, now);
        if (!invite || (invite.accepted && !includeAccepted)) return yield* new InviteNotFound();
        if (invite.accepted) return yield* repository.board(accountId, now);
        return { name: invite.name };
      });

      const acceptInvite = Effect.fnUntraced(function*(accountId: string, code: string) {
        const now = yield* currentTime;
        if (!allowInvite(accountId, now)) return yield* new RateLimitExceeded();
        const status = yield* repository.accept(accountId, code, now);
        if (status === 'profileRequired') return yield* new ProfileRequired();
        if (status === 'invalid') return yield* new InviteNotFound();
        return yield* repository.board(accountId, now);
      });

      const removeFriend = Effect.fnUntraced(function*(accountId: string, friendId: string) {
        const now = yield* currentTime;
        yield* repository.remove(accountId, friendId);
        return yield* repository.board(accountId, now);
      });

      const signOut = Effect.fnUntraced(function*(token: string) {
        yield* auth.signOut(token);
      });

      const deleteAccount = Effect.fnUntraced(function*(token: string) {
        const deleted = yield* auth.deleteAccount(token);
        if (!deleted) return yield* new AccountDeletionConflict();
      });

      return FriendsWorkflows.of({
        challenge, signIn, board, updateProfile, report, createInvite, previewInvite, acceptInvite,
        removeFriend, signOut, deleteAccount,
      });
    }),
  );
}
