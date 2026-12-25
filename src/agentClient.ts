import { Clock, Deferred, Effect, Exit, FiberSet, Schema, Scope } from 'effect';
import { createActor, setup, types } from 'xstate';
import { agentPolicy } from './agentPolicy';
import { AgentLoginExpired, AgentSessionConflict } from './friendsTransport';
import {
  type AgentCommand, agentSessionId, customCharacter, type CustomCharacter, phoneMessage,
  agentProtocolVersion as protocolVersion, agentRoutes as routes, theme, transparency, widgetPatch as agentPatch,
} from './agentProtocol';
import { native, type NativeFailure } from './native';
import { themeOrder } from './themes';

const inactivity = agentPolicy.inactivityMs;
const history = 12;
const appearance = Schema.Struct({ theme, transparency });
const connection = Schema.Struct({
  sessionId: agentSessionId, code: Schema.NonEmptyString,
  serverTime: Schema.optionalKey(Schema.Int), pairingExpiresAt: Schema.optionalKey(Schema.Int),
});

export type AgentPatch = typeof agentPatch.Type;
export type AgentView = typeof appearance.Type;
export type AgentRequest = (
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  sessionId: string | undefined,
  body?: unknown,
) => Effect.Effect<unknown, Error>;
export type AgentClientOptions = {
  request: AgentRequest;
  loginExpired: () => void;
  guard: (sessionId: string | null) => Promise<void>;
  images: (command: Extract<AgentCommand, { kind: 'stage' | 'create' | 'preview' }>, sessionId: string) => Promise<object | null>;
  created: (character: CustomCharacter) => void;
  characters: () => string[];
  read: () => { theme: string; transparency: number };
  write: (patch: AgentPatch, sessionId: string, deadline: number) => Effect.Effect<AgentView, NativeFailure | Schema.SchemaError>;
  changed: (view: {
    status: 'off' | 'connecting' | 'waiting' | 'approval' | 'ready' | 'disconnected';
    client: string; code: string; recent: string; reason: 'expired' | 'paired' | 'conflict' | '';
  }) => void;
  device?: string;
};

type Decision = 'approved' | 'denied';
type Phase = 'off' | 'connecting' | 'awaitingApproval' | 'ready' | 'disconnected';
type EntryKind =
  | 'connected' | 'approval' | 'approved' | 'denied' | 'expired' | 'conflict'
  | 'read' | 'applied' | 'failed' | 'stage' | 'create' | 'preview';
type Entry = { kind: EntryKind; detail?: string };
type Context = { client: string | null; entries: Entry[]; code: string; pairingMs: number; paired: boolean };
const initialContext = (): Context => ({ client: null, entries: [], code: '', pairingMs: agentPolicy.pairingMs, paired: false });
type Result = {
  status: 'approved' | 'denied' | 'ready' | 'ok' | 'applied' | 'failed';
  theme?: string;
  transparency?: number;
  message?: string;
  characters?: readonly string[];
};
export type AgentActivity = {
  state: Phase;
  client: string | null;
  entries: ReadonlyArray<Entry>;
};

const machine = setup({
  schemas: {
    context: types<Context>(),
    events: {
      enable: types<void>(),
      connected: types<{ code: string; pairingMs: number }>(),
      paired: types<void>(),
      failed: types<void>(),
      prompt: types<{ client: string | null }>(),
      active: types<void>(),
      approved: types<void>(),
      denied: types<void>(),
      entry: types<{ entry: Entry }>(),
      end: types<void>(),
    },
  },
  delays: { inactivity, pairing: ({ context }) => context.pairingMs },
}).createMachine({
  context: initialContext,
  initial: 'off',
  on: {
    entry: ({ context, event }) => ({
      context: { ...context, entries: [...context.entries, event.entry].slice(-history) },
    }),
  },
  states: {
    off: {
      on: {
        enable: { target: 'connecting', context: initialContext },
      },
    },
    connecting: {
      on: {
        connected: {
          target: 'ready',
          context: ({ context, event }) => ({ ...context, code: event.code, pairingMs: event.pairingMs }),
        },
        failed: { target: 'disconnected' },
        end: { target: 'disconnected' },
      },
    },
    awaitingApproval: {
      after: { inactivity: { target: 'disconnected' } },
      on: {
        approved: { target: 'ready' },
        denied: { target: 'disconnected' },
        end: { target: 'disconnected' },
      },
    },
    ready: {
      after: {
        inactivity: { target: 'disconnected' },
        pairing: ({ context }) => ({ context: { ...context, code: '' } }),
      },
      on: {
        paired: ({ context }) => ({ context: { ...context, code: '', paired: true } }),
        prompt: {
          target: 'awaitingApproval',
          context: ({ context, event }) => ({ ...context, client: event.client, code: '' }),
        },
        active: { target: 'ready', reenter: true },
        end: { target: 'disconnected' },
      },
    },
    disconnected: {
      on: {
        enable: { target: 'connecting', context: initialContext },
      },
    },
  },
});

const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

export function makeAgentClient(options: AgentClientOptions) {
  const { request, guard, read, write, changed, device = 'android' } = options;
  const actor = createActor(machine);
  let active = false;
  let session: string | null = null;
  let generation = 0;
  const scope = Scope.makeUnsafe();
  const jobs = Effect.runSync(FiberSet.make<unknown, never>().pipe(Scope.provide(scope)));
  const run = Effect.runSync(FiberSet.runtime(jobs)());
  let fiber: ReturnType<typeof run> | undefined;
  const remove = (sessionId: string) => request('DELETE', routes.session, sessionId).pipe(
    Effect.timeout('10 seconds'),
    Effect.catch(() => Effect.logWarning('Agent session cleanup failed')),
  );
  let approval: Deferred.Deferred<Decision> | undefined;
  let approved = false;

  const record = (kind: EntryKind, detail?: string) => {
    actor.send({ type: 'entry', entry: detail === undefined ? { kind } : { kind, detail } });
  };

  const invalidate = () => {
    active = false;
    run(native('clearAgentGuard', () => guard(null)).pipe(
      Effect.timeout('10 seconds'),
      Effect.catch((error) => Effect.logWarning('Agent guard cleanup failed', { reason: error._tag })),
    ));
    generation += 1;
    const ended = session;
    session = null;
    if (approval) Deferred.doneUnsafe(approval, Effect.succeed<Decision>('denied'));
    approval = undefined;
    return ended;
  };

  const release = () => {
    if (!active) return;
    const ended = invalidate();
    fiber?.interruptUnsafe();
    fiber = undefined;
    if (ended) run(remove(ended));
  };

  const abandon = () => {
    const ended = invalidate();
    if (ended) run(remove(ended));
  };

  actor.subscribe(({ value, context }) => {
    if (value === 'disconnected') release();
    const status = value === 'awaitingApproval' ? 'approval' : value === 'ready' && !approved ? 'waiting' : value;
    const recent = context.entries.at(-1)?.kind ?? '';
    changed({
      status,
      client: context.client ?? '',
      code: status === 'waiting' ? context.code : '',
      reason: status === 'waiting' && !context.code ? (context.paired ? 'paired' : 'expired')
        : status === 'disconnected' && recent === 'conflict' ? 'conflict' : '',
      recent,
    });
  });
  actor.start();

  const post = Effect.fn('Agent.post')(function*(sessionId: string, requestId: string, result: Result) {
    yield* request('POST', routes.result, sessionId, { requestId, result });
  });

  const dispatch = Effect.fn('Agent.dispatch')(function*(command: AgentCommand, sessionId: string, current: number) {
    if (approved === (command.kind === 'approve')) return yield* Effect.fail('unexpected-command' as const);
    if (command.deadline <= (yield* Clock.currentTimeMillis)) return yield* Effect.fail('expired-command' as const);
    switch (command.kind) {
      case 'approve': {
        const decision = Deferred.makeUnsafe<Decision>();
        approval = decision;
        record('approval', command.client);
        actor.send({ type: 'prompt', client: command.client ?? null });
        const remaining = command.deadline - (yield* Clock.currentTimeMillis);
        const outcome = remaining <= 0
          ? 'expired'
          : yield* Effect.race(
            Deferred.await(decision).pipe(Effect.map((value) => value)),
            Effect.sleep(remaining).pipe(Effect.as('expired' as const)),
          );
        if (approval === decision) approval = undefined;
        if (!active || current !== generation) return;
        if (outcome === 'expired') {
          record('expired');
          yield* post(sessionId, command.requestId, { status: 'failed', message: 'Approval expired' });
          actor.send({ type: 'denied' });
          return;
        }
        if (outcome === 'approved') {
          yield* Effect.tryPromise(() => guard(sessionId));
          approved = true;
        }
        record(outcome);
        yield* post(sessionId, command.requestId, { status: outcome });
        actor.send({ type: outcome === 'approved' ? 'approved' : 'denied' });
        return;
      }
      case 'probe': {
        yield* post(sessionId, command.requestId, { status: 'ready' });
        return;
      }
      case 'read': {
        actor.send({ type: 'active' });
        const view = yield* Schema.decodeUnknownEffect(appearance)(read());
        yield* post(sessionId, command.requestId, { status: 'ok', characters: [...themeOrder, ...options.characters()], theme: view.theme, transparency: view.transparency });
        record('read');
        return;
      }
      case 'create':
      case 'stage':
      case 'preview': {
        actor.send({ type: 'active' });
        const result = yield* Effect.gen(function*() {
          const value = yield* Effect.tryPromise(() => options.images(command, sessionId));
          if (command.kind !== 'create') return { status: 'ok' as const };
          const character = yield* Schema.decodeUnknownEffect(customCharacter)(value);
          options.created(character);
          return { status: 'applied' as const, theme: character.id };
        }).pipe(Effect.catch(() => Effect.succeed({ status: 'failed' as const, message: 'Phone could not process the image.' })));
        record(result.status === 'failed' ? 'failed' : command.kind);
        yield* post(sessionId, command.requestId, result);
        return;
      }
      case 'update': {
        const remaining = command.deadline - (yield* Clock.currentTimeMillis);
        if (remaining <= 0) {
          record('expired');
          yield* post(sessionId, command.requestId, { status: 'failed', message: 'Deadline passed' });
          return;
        }
        const decoded = yield* Schema.decodeUnknownEffect(agentPatch)(command.patch ?? {}).pipe(
          Effect.map((patch) => ({ ok: true as const, patch })),
          Effect.catch((error) => Effect.succeed({ ok: false as const, message: describe(error) })),
        );
        if (!decoded.ok) {
          record('failed', decoded.message);
          yield* post(sessionId, command.requestId, { status: 'failed', message: decoded.message });
          return;
        }
        actor.send({ type: 'active' });
        const written = yield* write(decoded.patch, sessionId, command.deadline).pipe(
          Effect.map((view) => ({ ok: true as const, view })),
          Effect.catch((error) => Effect.succeed({ ok: false as const, message: describe(error) })),
        );
        if (!written.ok) {
          record('failed', written.message);
          yield* post(sessionId, command.requestId, { status: 'failed', message: written.message });
          return;
        }
        const view = yield* Schema.decodeUnknownEffect(appearance)(written.view);
        record('applied');
        yield* post(sessionId, command.requestId, { status: 'applied', theme: view.theme, transparency: view.transparency });
        return;
      }
    }
  });

  const poll = Effect.fn('Agent.poll')(function*(sessionId: string, current: number) {
    while (active && current === generation) {
      const reply = yield* request('GET', routes.next, sessionId);
      if (!active || current !== generation) return;
      if (reply === null || reply === undefined) continue;
      const command = yield* Schema.decodeUnknownEffect(phoneMessage)(reply);
      if (command.kind === 'paired') {
        actor.send({ type: 'paired' });
        continue;
      }
      yield* dispatch(command, sessionId, current);
    }
  });

  const cycle = Effect.fn('Agent.cycle')(function*(current: number) {
    const started = yield* Clock.currentTimeMillis;
    const reply = yield* request('POST', routes.connect, undefined, { version: protocolVersion, device, images: true });
    const { sessionId, code, pairingExpiresAt, serverTime } = yield* Schema.decodeUnknownEffect(connection)(reply);
    if (!active || current !== generation) {
      yield* remove(sessionId);
      return;
    }
    session = sessionId;
    record('connected');
    const lifetime = pairingExpiresAt !== undefined && serverTime !== undefined
      ? pairingExpiresAt - serverTime : agentPolicy.pairingMs;
    const elapsed = Math.max(0, (yield* Clock.currentTimeMillis) - started);
    const pairingMs = Math.max(0, Math.min(agentPolicy.pairingMs, lifetime) - elapsed);
    actor.send({ type: 'connected', code: pairingMs ? code : '', pairingMs });
    yield* poll(sessionId, current);
  });

  function start() {
    if (active) return;
    active = true;
    approved = false;
    session = null;
    generation += 1;
    const current = generation;
    actor.send({ type: 'enable' });
    fiber = run(cycle(current).pipe(
      Effect.catch((error) => Effect.sync(() => {
        if (current !== generation) return;
        if (Schema.is(AgentLoginExpired)(error)) {
          invalidate();
          actor.send({ type: 'end' });
          options.loginExpired();
          return;
        }
        abandon();
        record(Schema.is(AgentSessionConflict)(error) ? 'conflict' : 'failed', describe(error));
        actor.send({ type: 'end' });
      })),
    ));
  }

  function stop() {
    actor.send({ type: 'end' });
    release();
    actor.stop();
    Effect.runFork(FiberSet.awaitEmpty(jobs).pipe(Effect.ensuring(Scope.close(scope, Exit.void))));
  }

  function decide(value: Decision) {
    const pending = approval;
    if (!pending) return;
    approval = undefined;
    Deferred.doneUnsafe(pending, Effect.succeed(value));
  }

  function activity(): AgentActivity {
    const snapshot = actor.getSnapshot();
    return {
      state: snapshot.value,
      client: snapshot.context.client,
      entries: snapshot.context.entries,
    };
  }

  return {
    start,
    stop,
    approve() {
      decide('approved');
    },
    deny() {
      decide('denied');
    },
    activity,
  };
}
