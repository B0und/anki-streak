import { createActorContext } from '@xstate/react';
import { DateTime, Effect, Option, Predicate, Schema } from 'effect';
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';
import { AppState } from 'react-native';
import { GoogleOneTapSignIn, GoogleSignInError, isCancelledResponse, isSuccessResponse } from 'react-native-nitro-google-signin';
import { createCallbackLogic, setup, types } from 'xstate';

import { reportEffectFailure, runAppEffect } from './effectReporting';
import {
  appSession, createdInvite, displayName, friendCode, friendsBoard, friendsRoutes, googleChallenge, invitePreview, type streakReport,
} from './friendsProtocol';
import { refreshWidget, widgetRefreshActor } from './widgetRefresh';

const configuredEndpoint: unknown = process.env.EXPO_PUBLIC_LEADERBOARD_URL;
const endpoint = typeof configuredEndpoint === 'string' ? configuredEndpoint : '';
export const friendsAvailable = endpoint.startsWith('https://') || (__DEV__ && endpoint.startsWith('http://'));
const sessionKey = 'leaderboard-session';

type Board = typeof friendsBoard.Type;
type Report = typeof streakReport.Type;

type Command =
  | { kind: 'load' | 'refresh' | 'signIn' | 'signOut' | 'deleteAccount' | 'invite' }
  | { kind: 'profile'; name: string }
  | { kind: 'preview' | 'accept'; code: string }
  | { kind: 'remove'; id: string }
  | { kind: 'report'; report: Report };

type Failure = 'unauthorized' | 'invalidCode' | 'rateLimited' | 'signInFailed' | 'deleteFailed' | 'friendsUnavailable';
type Result =
  | { kind: 'board'; board: Board }
  | { kind: 'signedIn'; token: string; board: Board | null }
  | { kind: 'signedOut' | 'cancelled' }
  | { kind: 'invite'; code: string }
  | { kind: 'preview'; name: string; code: string };

type State = {
  token: string | null;
  board: Board | null;
  command: Command;
  report: Report | null;
  attemptedAt: number | null;
  invite: string | null;
  openedInvite: string | null;
  checkedInvite: string | null;
  acceptedInvite: string | null;
  preview: { name: string; code: string } | null;
  name: string;
  code: string;
  failure: Failure | null;
};

const initialState: State = {
  token: null, board: null, command: { kind: 'load' }, report: null, attemptedAt: null, invite: null,
  openedInvite: null, checkedInvite: null, acceptedInvite: null, preview: null, name: '', code: '', failure: null,
};

class FriendsHttpError extends Schema.TaggedError<FriendsHttpError>()('FriendsHttpError', { status: Schema.Int }) {}

function signInErrorCode(error: unknown) {
  if (error instanceof GoogleSignInError) return error.code;
  if (error instanceof FriendsHttpError) return `http-${error.status}`;
  if (error === 'no-id-token' || error === 'network') return error;
  return undefined;
}

type Fields = Readonly<Record<string, string | number | boolean>>;

function client(token: string | null) {
  return Effect.fnUntraced(function*<S extends Schema.Decoder<unknown>>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    path: string,
    schema: S,
    payload?: Fields,
  ) {
    const headers = new Headers();
    if (token) headers.set('authorization', `Bearer ${token}`);
    const init: RequestInit = { method, headers };
    if (method !== 'GET' && payload) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(payload);
    }
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(`${endpoint.replace(/\/$/u, '')}${path}`, { ...init, signal }),
      catch: () => 'network' as const,
    });
    if (!response.ok) return yield* new FriendsHttpError({ status: response.status });
    if (response.status === 204) return yield* Schema.decodeUnknownEffect(schema)(undefined);
    const text = yield* Effect.tryPromise({ try: () => response.text(), catch: () => 'network' as const });
    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text);
  });
}

function hasStatus(error: unknown, status: number) {
  return Predicate.isTagged(error, 'FriendsHttpError') && 'status' in error && error.status === status;
}

const clearSession = Effect.tryPromise(() => deleteItemAsync(sessionKey));

const loadBoard = Effect.fnUntraced(function*(api: ReturnType<typeof client>) {
  const board = yield* api('GET', friendsRoutes.board, friendsBoard);
  if (!board.me || board.me.sharing) return board;
  return yield* api('PUT', friendsRoutes.profile, friendsBoard, { name: board.me.name, sharing: true });
});

const restore = Effect.fnUntraced(function*(): Effect.fn.Return<Result, Failure> {
  if (!friendsAvailable) return { kind: 'signedOut' };
  const token = yield* Effect.tryPromise(() => getItemAsync(sessionKey)).pipe(Effect.mapError(() => 'friendsUnavailable' as const));
  if (!token) return { kind: 'signedOut' };
  const api = client(token);
  const result = yield* Effect.result(loadBoard(api).pipe(
    Effect.timeout('10 seconds'),
    reportEffectFailure('friends.restore-leaderboard', signInErrorCode),
  ));
  if (result._tag === 'Success') return { kind: 'signedIn', token, board: result.success };
  if (hasStatus(result.failure, 401)) {
    yield* clearSession.pipe(reportEffectFailure('friends.clear-session'), Effect.ignore);
    return { kind: 'signedOut' };
  }
  return { kind: 'signedIn', token, board: null };
});

const perform = Effect.fnUntraced(function*(
  { command, token }: Pick<State, 'command' | 'token'>,
): Effect.fn.Return<Result, unknown> {
  const api = client(token);
  switch (command.kind) {
    case 'load':
      return { kind: 'board', board: yield* loadBoard(api) };
    case 'refresh':
      yield* Effect.tryPromise(refreshWidget).pipe(Effect.ignore);
      return { kind: 'board', board: yield* loadBoard(api) };
    case 'signIn': {
      const { nonce, webClientId } = yield* api('POST', friendsRoutes.challenge, googleChallenge).pipe(
        Effect.timeout('10 seconds'),
        reportEffectFailure('google-sign-in.challenge', signInErrorCode),
      );
      const response = yield* Effect.tryPromise(() => {
        GoogleOneTapSignIn.configure({ webClientId, nonce });
        return GoogleOneTapSignIn.presentExplicitSignIn();
      }).pipe(reportEffectFailure('google-sign-in.credential', signInErrorCode));
      if (isCancelledResponse(response)) return { kind: 'cancelled' };
      if (!isSuccessResponse(response) || !response.data.idToken) {
        return yield* Effect.fail('no-id-token').pipe(reportEffectFailure('google-sign-in.credential', signInErrorCode));
      }
      const session = yield* api('POST', friendsRoutes.signIn, appSession, { nonce, token: response.data.idToken }).pipe(
        Effect.timeout('10 seconds'),
        reportEffectFailure('google-sign-in.exchange', signInErrorCode),
      );
      yield* Effect.tryPromise(() => setItemAsync(sessionKey, session.token)).pipe(
        reportEffectFailure('google-sign-in.storage'),
      );
      const authenticated = client(session.token);
      const board = yield* loadBoard(authenticated).pipe(
        Effect.timeout('10 seconds'),
        reportEffectFailure('google-sign-in.leaderboard', signInErrorCode),
        Effect.orElseSucceed(() => null),
      );
      return { kind: 'signedIn', token: session.token, board };
    }
    case 'signOut':
      yield* api('POST', friendsRoutes.signOut, Schema.Undefined).pipe(
        Effect.timeout('5 seconds'), reportEffectFailure('friends.revoke-session', signInErrorCode), Effect.ignore,
      );
      yield* clearSession;
      return { kind: 'signedOut' };
    case 'deleteAccount':
      yield* api('DELETE', friendsRoutes.deleteAccount, Schema.Undefined);
      yield* clearSession;
      return { kind: 'signedOut' };
    case 'profile':
      return { kind: 'board', board: yield* api('PUT', friendsRoutes.profile, friendsBoard, { name: command.name, sharing: true }) };
    case 'invite':
      return { kind: 'invite', code: (yield* api('POST', friendsRoutes.invite, createdInvite)).code };
    case 'preview': {
      const result = yield* api('POST', friendsRoutes.preview, invitePreview, { code: command.code });
      return { kind: 'preview', name: result.name, code: command.code };
    }
    case 'accept':
      return { kind: 'board', board: yield* api('POST', friendsRoutes.accept, friendsBoard, { code: command.code }) };
    case 'remove':
      return { kind: 'board', board: yield* api('DELETE', friendsRoutes.remove.replace(':id', encodeURIComponent(command.id)), friendsBoard) };
    case 'report':
      yield* api('PUT', friendsRoutes.report, Schema.Undefined, command.report);
      return { kind: 'board', board: yield* api('GET', friendsRoutes.board, friendsBoard) };
  }
});

function failureFor(command: Command, error: unknown): Failure {
  if (hasStatus(error, 429)) return 'rateLimited';
  if (command.kind === 'signIn') return 'signInFailed';
  if (hasStatus(error, 401)) return 'unauthorized';
  if (hasStatus(error, 404) && (command.kind === 'preview' || command.kind === 'accept')) return 'invalidCode';
  if (hasStatus(error, 409) && command.kind === 'deleteAccount') return 'deleteFailed';
  return 'friendsUnavailable';
}

const execute = Effect.fnUntraced(function*(input: Pick<State, 'command' | 'token'>) {
  const task = perform(input);
  return yield* (input.command.kind === 'signIn' ? task : task.pipe(
    Effect.timeout('12 seconds'), reportEffectFailure(`friends.${input.command.kind}`, signInErrorCode),
  )).pipe(
    Effect.mapError((error) => failureFor(input.command, error)),
    Effect.tapError((failure) => failure === 'unauthorized'
      ? clearSession.pipe(reportEffectFailure('friends.clear-session'), Effect.ignore) : Effect.void),
  );
});

const watchReports = createCallbackLogic({
  run: ({ sendBack }) => {
    let last: ReturnType<typeof widgetRefreshActor.getSnapshot>['context']['check'] = null;
    const observe = ({ context: { check } }: ReturnType<typeof widgetRefreshActor.getSnapshot>) => {
      if (!check || check === last) return;
      last = check;
      if ((AppState.currentState ?? 'active') !== 'active') return;
      const activity = check.activity;
      const report = activity.kind === 'ready' && !activity.streakPending && activity.clock
        ? { streak: activity.streak, observedAt: activity.clock.at } : null;
      sendBack({ type: 'observation', report });
    };
    const subscription = widgetRefreshActor.subscribe(observe);
    observe(widgetRefreshActor.getSnapshot());
    return () => subscription.unsubscribe();
  },
});

function update(context: State, result: Result): State {
  switch (result.kind) {
    case 'signedOut':
      return { ...initialState, report: context.report, openedInvite: context.openedInvite };
    case 'signedIn':
      return { ...context, token: result.token, board: result.board, name: result.board?.me?.name ?? '',
        failure: result.board ? null : 'friendsUnavailable' };
    case 'board':
      return { ...context, board: result.board,
        name: !context.board || (context.command.kind === 'profile' && context.name.trim() === context.command.name)
          ? result.board.me?.name ?? '' : context.name,
        attemptedAt: context.command.kind === 'profile' ? null : context.attemptedAt,
        acceptedInvite: context.command.kind === 'accept' ? context.command.code : context.acceptedInvite,
        preview: context.command.kind === 'accept' ? null : context.preview,
        code: context.command.kind === 'accept' ? '' : context.code };
    case 'invite':
      return { ...context, invite: result.code };
    case 'preview':
      return { ...context, preview: result };
    case 'cancelled':
      return context;
  }
}

const machineSetup = setup({
  schemas: {
    context: types<State>(),
    events: {
      run: types<{ command: Exclude<Command, { kind: 'report' }> }>(),
      name: types<{ value: string }>(),
      code: types<{ value: string }>(),
      'invite.open': types<{ code: string }>(),
      'invite.close': types<{ code: string }>(),
      cancel: types<void>(),
      observation: types<{ report: Report | null }>(),
    },
  },
});

export const friendsMachine = machineSetup.createMachine({
  id: 'friends',
  context: initialState,
  initial: 'restoring',
  invoke: { src: watchReports },
  on: {
    observation: ({ context, event }) => ({ context: { ...context, report: event.report } }),
    'invite.open': ({ context, event }) => ({
      context: { ...context, openedInvite: event.code, checkedInvite: null, failure: null },
    }),
    'invite.close': ({ context, event }) => {
      if (context.openedInvite !== event.code) return;
      return { context: { ...context, openedInvite: null } };
    },
  },
  states: {
    restoring: {
      invoke: machineSetup.createInvoke({
        src: ({ signal }) => runAppEffect('friends.restore-session', restore(), { signal }),
        onDone: ({ context, event }) => ({ target: 'idle', context: update(context, event.output) }),
        onError: ({ context }) => ({ target: 'idle', context: { ...context, failure: 'friendsUnavailable' } }),
      }),
    },
    idle: {
      always: ({ context }) => {
        const { report } = context;
        const code = context.openedInvite;
        if (context.token && code && code !== context.checkedInvite && code !== context.acceptedInvite) {
          return { target: 'working', context: { ...context, checkedInvite: code, command: { kind: 'preview', code }, failure: null } };
        }
        if (!context.token || !context.board?.me?.sharing || !report || report.observedAt === context.attemptedAt) return;
        const now = DateTime.toEpochMillis(DateTime.nowUnsafe());
        if (now - report.observedAt > 10 * 60_000 || report.observedAt <= (context.board.me.report?.observedAt ?? 0)) return;
        return { target: 'working', context: { ...context, attemptedAt: report.observedAt, command: { kind: 'report', report } } };
      },
      on: {
        run: ({ context, event }) => {
          if (!friendsAvailable || (!context.token && event.command.kind !== 'signIn')) return;
          const attemptedAt = event.command.kind === 'refresh' ? null : context.attemptedAt;
          return { target: 'working', context: { ...context, attemptedAt, command: event.command, failure: null } };
        },
        name: ({ context, event }) => ({ context: { ...context, name: event.value } }),
        code: ({ context, event }) => ({ context: { ...context, code: event.value, preview: null } }),
        cancel: ({ context }) => ({ context: { ...context, preview: null } }),
      },
    },
    working: {
      invoke: machineSetup.createInvoke({
        schemas: { input: types<Pick<State, 'command' | 'token'>>(), error: types<Failure>() },
        input: ({ context }) => ({ command: context.command, token: context.token }),
        src: ({ input, signal }) => Effect.runPromise(execute(input), { signal }),
        onDone: ({ context, event }) => ({ target: 'idle', context: update(context, event.output) }),
        onError: ({ context, event }) => ({
          target: 'idle',
          context: event.error === 'unauthorized'
            ? { ...initialState, report: context.report, openedInvite: context.openedInvite, failure: 'unauthorized' }
            : { ...context, failure: event.error, preview: event.error === 'invalidCode' ? null : context.preview },
        }),
      }),
    },
  },
});

export const FriendsActor = createActorContext(friendsMachine);

export function validDisplayName(value: string) {
  return Option.getOrNull(Schema.decodeUnknownOption(displayName)(value.trim()));
}

export function validFriendCode(value: string) {
  return Option.getOrNull(Schema.decodeUnknownOption(friendCode)(value.trim()));
}
