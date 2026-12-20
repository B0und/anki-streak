// @effect-diagnostics unstableApiUsage:off -- This module defines the versioned mobile HTTP contract using the pinned Effect HttpApi API.
import { Context, Schema } from 'effect';
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiMiddleware, HttpApiSecurity } from 'effect/http-api';

import {
  appSession, createdInvite, friendsBoard, friendsRoutes, googleChallenge, inviteLookup, inviteStatus, nonce, profileUpdate, streakReport, userId,
} from '../src/friendsProtocol';

export class RateLimited extends Schema.TaggedError<RateLimited>()('RateLimited', {}, { httpApiStatus: 429 }) {}

export class CurrentAccount extends Context.Service<CurrentAccount, { id: string; token: string }>()('anki-streak/CurrentAccount') {}

export class AccountSession extends HttpApiMiddleware.Service<AccountSession, { provides: CurrentAccount }>()('anki-streak/AccountSession', {
  security: { bearer: HttpApiSecurity.bearer },
  error: [HttpApiError.Unauthorized, HttpApiError.InternalServerError],
}) {}

const auth = HttpApiGroup.make('auth').add(
  HttpApiEndpoint.post('challenge', friendsRoutes.challenge, {
    success: googleChallenge, error: [RateLimited, HttpApiError.InternalServerError],
  }),
  HttpApiEndpoint.post('signIn', friendsRoutes.signIn, {
    payload: Schema.Struct({ nonce, token: Schema.NonEmptyString.check(Schema.isMaxLength(16_384)) }),
    success: appSession, error: [HttpApiError.Unauthorized, HttpApiError.InternalServerError],
  }),
);

const friends = HttpApiGroup.make('friends').add(
  HttpApiEndpoint.get('board', friendsRoutes.board, { success: friendsBoard }),
  HttpApiEndpoint.put('profile', friendsRoutes.profile, { payload: profileUpdate, success: friendsBoard }),
  HttpApiEndpoint.put('report', friendsRoutes.report, {
    payload: streakReport, error: HttpApiError.BadRequest,
  }),
  HttpApiEndpoint.post('invite', friendsRoutes.invite, {
    success: createdInvite, error: [RateLimited, HttpApiError.Conflict],
  }),
  HttpApiEndpoint.post('preview', friendsRoutes.preview, {
    payload: inviteLookup, success: inviteStatus, error: [RateLimited, HttpApiError.NotFound],
  }),
  HttpApiEndpoint.post('accept', friendsRoutes.accept, {
    payload: createdInvite, success: friendsBoard, error: [RateLimited, HttpApiError.NotFound, HttpApiError.Conflict],
  }),
  HttpApiEndpoint.delete('remove', friendsRoutes.remove, {
    params: Schema.Struct({ id: userId }), success: friendsBoard,
  }),
  HttpApiEndpoint.post('signOut', friendsRoutes.signOut),
  HttpApiEndpoint.delete('deleteAccount', friendsRoutes.deleteAccount, { error: HttpApiError.Conflict }),
).middleware(AccountSession);

export const FriendsApi = HttpApi.make('anki-streak').add(auth, friends);
