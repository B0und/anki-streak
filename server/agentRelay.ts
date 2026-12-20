import { randomBytes } from 'node:crypto';

import { Clock, Deferred, Duration, Effect, Option, Result, Schema } from 'effect';

import {
  agentCapabilities,
  type agentCommand,
  agentRoutes,
  agentSessionHeader,
  agentSessionId,
  connectRequest,
  connectionStatusArgs,
  resultRequest,
  updateWidgetSettingsArgs,
  widgetSettingsArgs,
  type PhoneResult,
  type ResultRequest,
  type UpdateWidgetSettingsArgs,
  type WidgetPatch,
} from '../src/agentProtocol';

type Command = typeof agentCommand.Type;
type Grant = { accountId: string; id: string; name: string };

type Waiter = {
  readonly deferred: Deferred.Deferred<Command | null, never>;
  active: boolean;
  readonly expiresAt: number;
};

type Approval = {
  readonly requestId: string;
  readonly grantId: string;
  readonly client: string;
  readonly deadline: number;
  delivered: boolean;
};

type ProbeOutcome = { readonly ok: true; readonly token: string } | { readonly ok: false };
type Probe = {
  readonly requestId: string;
  readonly deadline: number;
  delivered: boolean;
  acked: boolean;
  resultReady: boolean;
  readonly deferred: Deferred.Deferred<ProbeOutcome, never>;
};

type InFlightOutcome =
  | { readonly ok: true; readonly result: PhoneResult }
  | { readonly ok: false; readonly reason: 'closed' | 'expired' };

type InFlight = {
  readonly requestId: string;
  readonly kind: 'read' | 'update';
  readonly deadline: number;
  readonly deferred: Deferred.Deferred<InFlightOutcome, never>;
};

type UpdateRecord = {
  readonly requestId: string;
  readonly patch: WidgetPatch;
  done: boolean;
  result?: PhoneResult;
};

type Ready = {
  readonly token: string;
  readonly waiter: Waiter;
  readonly grantId: string;
  readonly expiresAt: number;
};

type Session = {
  readonly id: string;
  readonly accountId: string;
  readonly loginId: string;
  readonly device: string;
  readonly version: number;
  readonly capabilities: readonly string[];
  lastSeen: number;
  lastActivity: number;
  grantId: string | null;
  approval: Approval | null;
  probe: Probe | null;
  ready: Ready | null;
  waitingPoll: Waiter | null;
  inFlight: InFlight | null;
  readonly requests: Map<string, RequestRecord>;
  closed: boolean;
};

type RequestRecord = UpdateRecord;

export type AgentToolResult =
  | { status: 'unavailable'; instructions: string }
  | { status: 'awaiting_approval' }
  | { status: 'busy' }
  | {
    status: 'ready';
    sessionId: string;
    device: string;
    capabilities: readonly string[];
    readinessToken: string;
  }
  | { status: 'rejected'; reason?: string; message: string }
  | { status: 'pending' }
  | { status: 'recheck_required'; message: string }
  | { status: 'unknown'; message: string }
  | PhoneResult;

export type AgentRelayOptions = Partial<{
  onClose: (sessionId: string) => void;
  pollHoldMs: number;
  approvalTimeoutMs: number;
  probeTimeoutMs: number;
  replyTimeoutMs: number;
  inactivityMs: number;
  sweepIntervalMs: number;
  maxSessions: number;
  maxRequests: number;
}>;

const noStore = {
  'cache-control': 'no-store, no-cache, must-revalidate',
  pragma: 'no-cache',
} as const;

class BodyReadError extends Schema.TaggedError<BodyReadError>()('BodyReadError', {}) {}

const maxBodyBytes = 32_768;
const unavailableInstructions =
  'Open Anki Streak → Settings → Agent mode, enable it, and keep the app open. Then call get_connection_status again.';

const rejectedArguments = {
  status: 'rejected' as const,
  reason: 'invalid_arguments' as const,
  message: 'Invalid tool arguments.',
};

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore });
}

function empty(status: number) {
  return new Response(null, { status, headers: noStore });
}

function unavailable() {
  return { status: 'unavailable' as const, instructions: unavailableInstructions };
}

function id(value: number) {
  return randomBytes(value).toString('base64url');
}

function positive(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function resolve<A>(deferred: Deferred.Deferred<A, never>, value: A) {
  Deferred.doneUnsafe(deferred, Effect.succeed(value));
}

function samePatch(left: WidgetPatch, right: WidgetPatch) {
  return left.theme === right.theme && left.transparency === right.transparency;
}

function approvalCommand(approval: Approval): Command {
  return {
    kind: 'approve',
    requestId: approval.requestId,
    deadline: approval.deadline,
    client: approval.client,
  };
}

function probeCommand(probe: Probe): Command {
  return { kind: 'probe', requestId: probe.requestId, deadline: probe.deadline };
}

function decodeBody<S extends Schema.Constraint>(request: Request, schema: S) {
  return Effect.gen(function*() {
    const text = yield* Effect.tryPromise({
      try: () => request.text(),
      catch: () => new BodyReadError(),
    }).pipe(Effect.orElseSucceed(() => ''));
    if (text.length === 0 || text.length > maxBodyBytes) return null;
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(Schema.fromJsonString(schema), { onExcessProperty: 'error' })(text),
    );
    return Result.isSuccess(decoded) ? decoded.success : null;
  });
}

export function makeAgentRelay(options: AgentRelayOptions = {}) {
  const pollHoldMs = positive(options.pollHoldMs, 30_000);
  const approvalTimeoutMs = positive(options.approvalTimeoutMs, 5 * 60_000);
  const probeTimeoutMs = positive(options.probeTimeoutMs, 5000);
  const replyTimeoutMs = positive(options.replyTimeoutMs, 10_000);
  const inactivityMs = positive(options.inactivityMs, 15 * 60_000);
  const sweepIntervalMs = positive(options.sweepIntervalMs, 5000);
  const maxSessions = positive(options.maxSessions, 1024);
  const maxRequests = positive(options.maxRequests, 128);

  const sessions = new Map<string, Session>();
  const accounts = new Map<string, Session>();
  let disposed = false;

  function closeSession(session: Session) {
    if (session.closed) return;
    session.closed = true;
    options.onClose?.(session.id);
    if (sessions.get(session.id) === session) sessions.delete(session.id);
    if (accounts.get(session.accountId) === session) accounts.delete(session.accountId);
    session.ready = null;
    session.approval = null;
    const waiter = session.waitingPoll;
    if (waiter) {
      session.waitingPoll = null;
      waiter.active = false;
      resolve(waiter.deferred, null);
    }
    const probe = session.probe;
    if (probe) {
      session.probe = null;
      resolve(probe.deferred, { ok: false });
    }
    const flight = session.inFlight;
    if (flight) {
      session.inFlight = null;
      resolve(flight.deferred, { ok: false, reason: 'closed' });
    }
    session.requests.clear();
  }

  function expireSession(session: Session, now: number) {
    if (session.closed) return true;
    const idle = now - session.lastActivity >= inactivityMs;
    const approvalExpired = session.approval !== null && now >= session.approval.deadline;
    const abandoned = !session.approval?.delivered && now - session.lastSeen > pollHoldMs + 15_000;
    if (idle || approvalExpired || abandoned) {
      closeSession(session);
      return true;
    }
    return false;
  }

  function deliverWaiting(session: Session, command: Command) {
    const waiter = session.waitingPoll;
    if (!waiter || !waiter.active) return false;
    session.waitingPoll = null;
    waiter.active = false;
    if (session.ready?.waiter === waiter) session.ready = null;
    resolve(waiter.deferred, command);
    return true;
  }

  function bindReadyIfPossible(session: Session, now: number) {
    const probe = session.probe;
    if (!probe || !probe.acked || !probe.resultReady) return;
    const waiter = session.waitingPoll;
    if (!waiter || !waiter.active || session.ready || session.grantId === null) return;
    if (now >= waiter.expiresAt) return;
    const token = id(32);
    session.probe = null;
    session.ready = {
      token,
      waiter,
      grantId: session.grantId,
      expiresAt: Math.min(now + pollHoldMs, waiter.expiresAt),
    };
    resolve(probe.deferred, { ok: true, token });
  }

  function readyResult(session: Session, token: string) {
    return {
      status: 'ready' as const,
      sessionId: session.id,
      device: session.device,
      capabilities: [...session.capabilities],
      readinessToken: token,
    };
  }

  function authenticate(raw: string | null, accountId: string, loginId: string, now: number) {
    if (!raw) return null;
    const decoded = Schema.decodeUnknownOption(agentSessionId)(raw);
    if (Option.isNone(decoded)) return null;
    const session = sessions.get(decoded.value);
    if (!session || session.closed) return null;
    if (session.accountId !== accountId || session.loginId !== loginId) return null;
    if (expireSession(session, now)) return null;
    return session;
  }

  function uniqueSessionId() {
    for (;;) {
      const candidate = id(32);
      if (!sessions.has(candidate)) return candidate;
    }
  }

  const connectPhone = Effect.fnUntraced(function*(request: Request, accountId: string, loginId: string) {
    if (disposed) return empty(503);
    const body = yield* decodeBody(request, connectRequest);
    if (!body) return empty(400);
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.sync(() => {
      if (disposed) return empty(503);
      const existing = accounts.get(accountId);
      if (existing && !expireSession(existing, now)) return empty(409);
      if (sessions.size >= maxSessions) {
        for (const session of sessions.values()) expireSession(session, now);
        if (sessions.size >= maxSessions) return empty(503);
      }
      const sessionId = uniqueSessionId();
      const session: Session = {
        id: sessionId,
        accountId,
        loginId,
        device: body.device,
        version: body.version,
        capabilities: [...agentCapabilities],
        lastSeen: now,
        lastActivity: now,
        grantId: null,
        approval: null,
        probe: null,
        ready: null,
        waitingPoll: null,
        inFlight: null,
        requests: new Map(),
        closed: false,
      };
      sessions.set(sessionId, session);
      accounts.set(accountId, session);
      return reply({ sessionId });
    });
  });

  const nextPhone = Effect.fnUntraced(function*(request: Request, accountId: string, loginId: string) {
    const raw = request.headers.get(agentSessionHeader);
    if (!raw) return empty(410);
    const now = yield* Clock.currentTimeMillis;
    const registered = yield* Effect.sync(() => {
      const session = authenticate(raw, accountId, loginId, now);
      if (!session) return { kind: 'auth' as const };
      if (session.waitingPoll?.active || session.inFlight || session.approval?.delivered) return { kind: 'conflict' as const };
      session.lastSeen = now;
      if (session.waitingPoll) {
        const stale = session.waitingPoll;
        session.waitingPoll = null;
        if (session.ready?.waiter === stale) session.ready = null;
      }
      const waiter: Waiter = {
        deferred: Deferred.makeUnsafe<Command | null>(),
        active: true,
        expiresAt: now + pollHoldMs,
      };
      session.waitingPoll = waiter;
      if (session.approval && !session.approval.delivered) {
        session.approval.delivered = true;
        deliverWaiting(session, approvalCommand(session.approval));
      } else if (session.probe && !session.probe.delivered) {
        session.probe.delivered = true;
        deliverWaiting(session, probeCommand(session.probe));
      } else {
        bindReadyIfPossible(session, now);
      }
      return { kind: 'registered' as const, session, waiter };
    });
    if (registered.kind === 'auth') return empty(410);
    if (registered.kind === 'conflict') return empty(409);
    const { session, waiter } = registered;
    const delivered = yield* Deferred.await(waiter.deferred).pipe(
      Effect.timeoutOption(Duration.millis(pollHoldMs)),
      Effect.ensuring(Effect.sync(() => {
        waiter.active = false;
        if (session.waitingPoll === waiter) {
          session.waitingPoll = null;
          if (session.ready?.waiter === waiter) session.ready = null;
        }
      })),
    );
    if (session.closed) return empty(410);
    if (Option.isNone(delivered) || delivered.value === null) return empty(204);
    return reply(delivered.value);
  });

  function handleResult(session: Session, body: ResultRequest, now: number) {
    const { requestId, result } = body;
    const approval = session.approval;
    if (approval && approval.requestId === requestId) {
      if (now >= approval.deadline) {
        session.approval = null;
        closeSession(session);
        return 409;
      }
      if (!approval.delivered) return 409;
      if (result.status === 'approved') {
        session.approval = null;
        session.grantId = approval.grantId;
        session.lastActivity = now;
        return 204;
      }
      if (result.status === 'denied' || result.status === 'failed') {
        session.approval = null;
        closeSession(session);
        return 204;
      }
      return 400;
    }

    const probe = session.probe;
    if (probe && probe.requestId === requestId) {
      if (now >= probe.deadline) {
        session.probe = null;
        resolve(probe.deferred, { ok: false });
        closeSession(session);
        return 409;
      }
      if (!probe.delivered) return 409;
      if (result.status === 'ready') {
        probe.acked = true;
        probe.resultReady = true;
        bindReadyIfPossible(session, now);
        return 204;
      }
      if (result.status === 'failed') {
        session.probe = null;
        resolve(probe.deferred, { ok: false });
        return 204;
      }
      return 400;
    }

    const flight = session.inFlight;
    if (flight && flight.requestId === requestId) {
      if (now >= flight.deadline) {
        session.inFlight = null;
        resolve(flight.deferred, { ok: false, reason: 'expired' });
        closeSession(session);
        return 409;
      }
      const allowed = flight.kind === 'read'
        ? result.status === 'ok' || result.status === 'failed'
        : result.status === 'applied' || result.status === 'failed';
      if (!allowed) return 400;
      session.inFlight = null;
      if (flight.kind === 'update') {
        const record = session.requests.get(requestId);
        if (record) {
          record.done = true;
          record.result = result;
        }
      }
      resolve(flight.deferred, { ok: true, result });
      return 204;
    }

    return 404;
  }

  const resultPhone = Effect.fnUntraced(function*(request: Request, accountId: string, loginId: string) {
    const raw = request.headers.get(agentSessionHeader);
    if (!raw) return empty(410);
    const before = yield* Clock.currentTimeMillis;
    const session = yield* Effect.sync(() => authenticate(raw, accountId, loginId, before));
    if (!session) return empty(410);
    const body = yield* decodeBody(request, resultRequest);
    if (!body) return empty(400);
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.sync(() => {
      if (session.closed) return empty(410);
      if (expireSession(session, now)) return empty(410);
      const status = handleResult(session, body, now);
      if (status === 204) session.lastSeen = now;
      return empty(status);
    });
  });

  const deletePhone = Effect.fnUntraced(function*(request: Request, accountId: string, loginId: string) {
    const raw = request.headers.get(agentSessionHeader);
    if (!raw) return empty(410);
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.sync(() => {
      const session = authenticate(raw, accountId, loginId, now);
      if (!session) return empty(410);
      closeSession(session);
      return empty(204);
    });
  });

  const connectionStatus = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(connectionStatusArgs, { onExcessProperty: 'error' })(args === undefined ? {} : args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const session = accounts.get(grant.accountId);
      if (!session || expireSession(session, now)) return { kind: 'result' as const, result: unavailable() };
      if (session.grantId !== null && session.grantId !== grant.id) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      if (session.approval) {
        if (session.approval.grantId !== grant.id) {
          return { kind: 'result' as const, result: { status: 'busy' as const } };
        }
        if (!session.approval.delivered && session.waitingPoll?.active) {
          session.approval.delivered = true;
          deliverWaiting(session, approvalCommand(session.approval));
        }
        return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
      }
      if (session.grantId === null) {
        const approval: Approval = {
          requestId: id(18),
          grantId: grant.id,
          client: grant.name.trim().slice(0, 200) || 'MCP client',
          deadline: now + approvalTimeoutMs,
          delivered: false,
        };
        session.approval = approval;
        if (session.waitingPoll?.active) {
          approval.delivered = true;
          deliverWaiting(session, approvalCommand(approval));
        }
        return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
      }
      if (session.inFlight) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      if (session.probe) {
        return { kind: 'probe' as const, session, probe: session.probe };
      }
      if (session.ready) {
        const ready = session.ready;
        if (
          ready.grantId === grant.id
          && ready.waiter.active
          && session.waitingPoll === ready.waiter
          && now < ready.expiresAt
        ) {
          return { kind: 'result' as const, result: readyResult(session, ready.token) };
        }
        session.ready = null;
      }
      const probe: Probe = {
        requestId: id(18),
        deadline: now + probeTimeoutMs,
        delivered: false,
        acked: false,
        resultReady: false,
        deferred: Deferred.makeUnsafe<ProbeOutcome>(),
      };
      session.probe = probe;
      if (session.waitingPoll?.active) {
        probe.delivered = true;
        if (!deliverWaiting(session, probeCommand(probe))) probe.delivered = false;
      }
      return { kind: 'probe' as const, session, probe };
    });
    if (prepared.kind === 'result') return prepared.result;
    const { session, probe } = prepared;
    const outcome = yield* Deferred.await(probe.deferred).pipe(
      Effect.timeoutOption(Duration.millis(probeTimeoutMs)),
      Effect.ensuring(Effect.sync(() => {
        if (session.probe === probe) {
          session.probe = null;
          resolve(probe.deferred, { ok: false });
        }
      })),
    );
    if (Option.isNone(outcome) || !outcome.value.ok) {
      yield* Effect.sync(() => {
        if (!session.closed) closeSession(session);
      });
      return {
        status: 'unavailable' as const,
        instructions: 'Keep Anki Streak open in the foreground and call get_connection_status again.',
      };
    }
    if (session.closed) {
      return {
        status: 'unavailable' as const,
        instructions: 'Keep Anki Streak open in the foreground and call get_connection_status again.',
      };
    }
    const ready = session.ready;
    if (!ready || ready.token !== outcome.value.token) {
      return { status: 'recheck_required' as const, message: 'Check readiness again before continuing.' };
    }
    return readyResult(session, outcome.value.token);
  });

  const getWidgetSettings = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(widgetSettingsArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const session = sessions.get(decoded.success.sessionId);
      if (!session || session.accountId !== grant.accountId || expireSession(session, now)) {
        return { kind: 'result' as const, result: unavailable() };
      }
      if (!session.capabilities.includes('get_widget_settings')) {
        return {
          kind: 'result' as const,
          result: { status: 'rejected' as const, message: 'Reading widget settings is not supported.' },
        };
      }
      if (session.grantId !== grant.id) {
        if (session.approval?.grantId === grant.id) {
          return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
        }
        if (session.grantId !== null || session.approval) {
          return { kind: 'result' as const, result: { status: 'busy' as const } };
        }
        return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
      }
      if (session.inFlight || session.probe) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      const waiter = session.waitingPoll;
      if (!waiter || !waiter.active || session.ready?.waiter !== waiter || now >= waiter.expiresAt) {
        if (waiter && now >= waiter.expiresAt && session.waitingPoll === waiter) {
          session.waitingPoll = null;
          waiter.active = false;
          resolve(waiter.deferred, null);
        }
        if (session.ready) session.ready = null;
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status before reading.' },
        };
      }
      const requestId = id(18);
      const deadline = now + replyTimeoutMs;
      const flight: InFlight = {
        requestId,
        kind: 'read',
        deadline,
        deferred: Deferred.makeUnsafe<InFlightOutcome>(),
      };
      session.lastActivity = now;
      session.inFlight = flight;
      const delivered = deliverWaiting(session, { kind: 'read', requestId, deadline });
      if (!delivered) {
        session.inFlight = null;
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status before reading.' },
        };
      }
      return { kind: 'flight' as const, session, flight };
    });
    if (prepared.kind === 'result') return prepared.result;
    const { session, flight } = prepared;
    const outcome = yield* Deferred.await(flight.deferred).pipe(
      Effect.timeoutOption(Duration.millis(replyTimeoutMs)),
      Effect.ensuring(Effect.sync(() => {
        if (session.inFlight === flight) session.inFlight = null;
      })),
    );
    if (Option.isNone(outcome)) {
      yield* Effect.sync(() => {
        if (!session.closed) closeSession(session);
      });
      return { status: 'unknown' as const, message: 'The phone did not reply. Reconnect before reading again.' };
    }
    if (!outcome.value.ok) {
      return { status: 'unknown' as const, message: 'The session ended before the phone replied.' };
    }
    return outcome.value.result;
  });

  const updateWidgetSettings = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(updateWidgetSettingsArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const input: UpdateWidgetSettingsArgs = decoded.success;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const session = sessions.get(input.sessionId);
      if (!session || session.accountId !== grant.accountId || expireSession(session, now)) {
        return { kind: 'result' as const, result: unavailable() };
      }
      if (!session.capabilities.includes('update_widget_settings')) {
        return {
          kind: 'result' as const,
          result: { status: 'rejected' as const, message: 'Updating widget settings is not supported.' },
        };
      }
      if (session.grantId !== grant.id) {
        if (session.approval?.grantId === grant.id) {
          return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
        }
        if (session.grantId !== null || session.approval) {
          return { kind: 'result' as const, result: { status: 'busy' as const } };
        }
        return { kind: 'result' as const, result: { status: 'awaiting_approval' as const } };
      }
      const previous = session.requests.get(input.requestId);
      if (previous) {
        if (!samePatch(previous.patch, input.patch)) {
          return {
            kind: 'result' as const,
            result: {
              status: 'rejected' as const,
              reason: 'request_id_conflict' as const,
              message: 'Request ID was reused with different content.',
            },
          };
        }
        if (!previous.done || !previous.result) {
          return { kind: 'result' as const, result: { status: 'pending' as const } };
        }
        return { kind: 'result' as const, result: previous.result };
      }
      if (session.inFlight) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      let ready = session.ready;
      const waiter = session.waitingPoll;
      if (ready && (!ready.waiter.active || waiter !== ready.waiter || now >= ready.expiresAt)) {
        session.ready = null;
        ready = null;
      }
      if (
        !ready
        || !waiter
        || !waiter.active
        || now >= waiter.expiresAt
        || ready.token !== input.readinessToken
        || ready.grantId !== grant.id
      ) {
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before editing.' },
        };
      }
      const requestId = input.requestId;
      const patch = input.patch;
      const deadline = now + replyTimeoutMs;
      const flight: InFlight = {
        requestId,
        kind: 'update',
        deadline,
        deferred: Deferred.makeUnsafe<InFlightOutcome>(),
      };
      if (session.requests.size >= maxRequests) {
        return { kind: 'result' as const, result: { status: 'rejected' as const, message: 'Session edit limit reached. Reconnect to continue.' } };
      }
      session.ready = null;
      session.requests.set(requestId, { requestId, patch, done: false });
      session.lastActivity = now;
      session.inFlight = flight;
      const delivered = deliverWaiting(session, { kind: 'update', requestId, deadline, patch });
      if (!delivered) {
        session.inFlight = null;
        session.requests.delete(requestId);
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before editing.' },
        };
      }
      return { kind: 'flight' as const, session, flight };
    });
    if (prepared.kind === 'result') return prepared.result;
    const { session, flight } = prepared;
    const outcome = yield* Deferred.await(flight.deferred).pipe(
      Effect.timeoutOption(Duration.millis(replyTimeoutMs)),
      Effect.ensuring(Effect.sync(() => {
        if (session.inFlight === flight) session.inFlight = null;
      })),
    );
    if (Option.isNone(outcome)) {
      yield* Effect.sync(() => {
        if (!session.closed) closeSession(session);
      });
      return {
        status: 'unknown' as const,
        message: 'The edit may not have been applied. Reconnect and read back the settings before trying again.',
      };
    }
    if (!outcome.value.ok) {
      return {
        status: 'unknown' as const,
        message: 'The session ended after dispatch. Reconnect and read back the settings before trying again.',
      };
    }
    return outcome.value.result;
  });

  function phone(request: Request, accountId: string, loginId: string): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    if (disposed) return Promise.resolve(empty(503));
    let effect: Effect.Effect<Response>;
    if (method === 'POST' && path === agentRoutes.connect) {
      effect = connectPhone(request, accountId, loginId);
    } else if (method === 'GET' && path === agentRoutes.next) {
      effect = nextPhone(request, accountId, loginId);
    } else if (method === 'POST' && path === agentRoutes.result) {
      effect = resultPhone(request, accountId, loginId);
    } else if (method === 'DELETE' && path === agentRoutes.session) {
      effect = deletePhone(request, accountId, loginId);
    } else if (path === agentRoutes.connect || path === agentRoutes.next
      || path === agentRoutes.result || path === agentRoutes.session) {
      effect = Effect.succeed(empty(405));
    } else {
      effect = Effect.succeed(empty(404));
    }
    return Effect.runPromise(effect, { signal: request.signal }).catch(() => {
      if (request.signal.aborted) return empty(method === 'GET' ? 204 : 499);
      return empty(500);
    });
  }

  function tool(grant: Grant, name: string, args: unknown): Promise<AgentToolResult> {
    if (disposed) return Promise.resolve(unavailable());
    switch (name) {
      case 'get_connection_status':
        return Effect.runPromise(connectionStatus(grant, args));
      case 'get_widget_settings':
        return Effect.runPromise(getWidgetSettings(grant, args));
      case 'update_widget_settings':
        return Effect.runPromise(updateWidgetSettings(grant, args));
      default:
        return Promise.resolve({
          status: 'rejected',
          reason: 'unknown_tool',
          message: `Unknown tool: ${name}`,
        });
    }
  }

  function revoke(idToRevoke: string) {
    for (const session of sessions.values()) {
      if (session.grantId === idToRevoke || session.approval?.grantId === idToRevoke) closeSession(session);
    }
  }

  function disconnect(loginId: string) {
    for (const session of sessions.values()) {
      if (session.loginId === loginId) closeSession(session);
    }
  }

  const sweepFiber = Effect.runFork(
    Effect.forever(
      Effect.gen(function*() {
        yield* Effect.sleep(Duration.millis(sweepIntervalMs));
        const now = yield* Clock.currentTimeMillis;
        yield* Effect.sync(() => {
          if (disposed) return;
          for (const session of sessions.values()) expireSession(session, now);
        });
      }),
    ).pipe(Effect.ignore),
  );

  function dispose() {
    if (disposed) return;
    disposed = true;
    sweepFiber.interruptUnsafe();
    for (const session of sessions.values()) closeSession(session);
    sessions.clear();
    accounts.clear();
  }

  return { phone, tool, revoke, disconnect, dispose };
}
