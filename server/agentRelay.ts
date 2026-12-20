import { randomBytes } from 'node:crypto';

import { Clock, Deferred, Duration, Effect, Option, Result, Schema } from 'effect';

import {
  agentCapabilities,
  type phoneMessage,
  agentRoutes,
  agentSessionHeader,
  agentSessionId,
  connectRequest,
  connectionStatusArgs,
  createCharacterArgs,
  palette,
  previewWidgetArgs,
  resultRequest,
  startAssetArgs,
  updateWidgetSettingsArgs,
  widgetSettingsArgs,
  type CreateCharacterArgs,
  type PhoneResult,
  type PreviewWidgetArgs,
  type ResultRequest,
  type StartAssetArgs,
  type UpdateWidgetSettingsArgs,
  type WidgetPatch,
} from '../src/agentProtocol';
import { agentPolicy } from '../src/agentPolicy';
import { transferPrefix, type AgentTransfers, type TransferKind } from './agentTransfers';

type Command = typeof phoneMessage.Type;
type Grant = { accountId: string; id: string; name: string };

/** Capabilities reported by a phone that accepts image transfers. */
const imageCapabilities = [
  'get_character_requirements',
  'begin_character_upload',
  'create_character',
  'preview_widget',
] as const;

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
  readonly deferred: Deferred.Deferred<ProbeOutcome, never>;
};

type InFlightOutcome =
  | { readonly ok: true; readonly result: PhoneResult }
  | { readonly ok: false; readonly reason: 'closed' | 'expired' };

type InFlight = {
  readonly requestId: string;
  readonly kind: 'read' | 'update' | 'create' | 'stage' | 'preview';
  readonly deadline: number;
  readonly transfer?: { readonly asset: string; readonly kind: TransferKind };
  readonly deferred: Deferred.Deferred<InFlightOutcome, never>;
};

export type LastTransfer = {
  readonly asset: string;
  readonly kind: TransferKind;
  readonly ok: boolean;
  readonly message?: string;
};

type UploadResponse = { status: 'upload'; asset: string; uploadUrl: string };
type PreviewResponse = { status: 'preview'; downloadUrl: string };

type UpdateRecord = {
  readonly kind: 'update';
  readonly requestId: string;
  readonly patch: WidgetPatch;
  done: boolean;
  result?: PhoneResult;
};

type CreateParams = Omit<CreateCharacterArgs, 'sessionId' | 'requestId' | 'readinessToken'>;

type CreateRecord = {
  readonly kind: 'create';
  readonly requestId: string;
  readonly params: CreateParams;
  done: boolean;
  result?: PhoneResult;
};

type TransferResult = { status: 'ok' | 'failed'; asset: string; message?: string };
type UploadRecord = { readonly kind: 'upload'; response: UploadResponse | TransferResult };
type PreviewRecord = {
  readonly kind: 'preview';
  readonly params: Pick<PreviewWidgetArgs, 'theme' | 'transparency' | 'happy'>;
  response: PreviewResponse | TransferResult;
};
type RequestRecord = UpdateRecord | CreateRecord | UploadRecord | PreviewRecord;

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
  pairingNotice: boolean;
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
  readonly assets: Set<string>;
  lastTransfer: LastTransfer | null;
  stages: number;
  closed: boolean;
};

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
    lastTransfer?: LastTransfer;
  }
  | { status: 'rejected'; reason?: string; message: string }
  | { status: 'pending' }
  | { status: 'recheck_required'; message: string }
  | { status: 'unknown'; message: string }
  | UploadResponse
  | PreviewResponse
  | TransferResult
  | PhoneResult;

export type AgentRelayOptions = {
  readonly origin: string;
  readonly transfers: AgentTransfers;
  readonly pair: (accountId: string, sessionId: string) => { code: string; serverTime: number; pairingExpiresAt: number };
} & Partial<{
  onClose: (sessionId: string) => void;
  pollHoldMs: number;
  approvalTimeoutMs: number;
  probeTimeoutMs: number;
  replyTimeoutMs: number;
  transferTimeoutMs: number;
  maxStages: number;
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

function sameCreate(left: CreateParams, right: CreateParams) {
  return left.name === right.name
    && left.palette === right.palette
    && left.waiting === right.waiting
    && left.happy === right.happy;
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

export function makeAgentRelay(options: AgentRelayOptions) {
  const origin = new URL(options.origin).origin;
  const transfers = options.transfers;
  const pollHoldMs = positive(options.pollHoldMs, 30_000);
  const approvalTimeoutMs = positive(options.approvalTimeoutMs, 5 * 60_000);
  const probeTimeoutMs = positive(options.probeTimeoutMs, 5000);
  const replyTimeoutMs = positive(options.replyTimeoutMs, 10_000);
  const transferTimeoutMs = positive(options.transferTimeoutMs, agentPolicy.transferMs + agentPolicy.acknowledgementMs);
  const maxStages = positive(options.maxStages, agentPolicy.maxUploadsPerSession);
  const inactivityMs = positive(options.inactivityMs, agentPolicy.inactivityMs);
  const sweepIntervalMs = positive(options.sweepIntervalMs, 5000);
  const maxSessions = positive(options.maxSessions, 1024);
  const maxRequests = positive(options.maxRequests, 128);

  const sessions = new Map<string, Session>();
  const accounts = new Map<string, Session>();
  let disposed = false;

  const transferUrl = (token: string) => `${origin}${transferPrefix}${token}`;

  function closeSession(session: Session) {
    if (session.closed) return;
    session.closed = true;
    options.onClose?.(session.id);
    transfers.close(session.id);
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
    session.assets.clear();
  }

  function transferring(session: Session) {
    const flight = session.inFlight;
    return flight !== null && (flight.kind === 'stage' || flight.kind === 'preview');
  }

  function expireTransfer(session: Session, now: number) {
    const flight = session.inFlight;
    if (!flight || !flight.transfer || now < flight.deadline) return;
    session.inFlight = null;
    session.lastSeen = now;
    settleTransfer(session, flight, false, 'The phone did not finish the transfer in time.');
    resolve(flight.deferred, { ok: false, reason: 'expired' });
  }

  function expireSession(session: Session, now: number) {
    if (session.closed) return true;
    expireTransfer(session, now);
    if (transferring(session)) return false;
    const idle = now - session.lastActivity >= inactivityMs;
    const approvalExpired = session.approval !== null && now >= session.approval.deadline;
    const abandoned = !session.approval?.delivered && now - session.lastSeen > pollHoldMs + 15_000;
    if (idle || approvalExpired || abandoned) {
      closeSession(session);
      return true;
    }
    return false;
  }

  function settleTransfer(session: Session, flight: InFlight, ok: boolean, message?: string) {
    const transfer = flight.transfer;
    if (!transfer) return;
    if (!ok) transfers.close(session.id);
    const record = session.requests.get(flight.requestId);
    if (record?.kind === 'upload' || record?.kind === 'preview') {
      record.response = { status: ok ? 'ok' : 'failed', asset: transfer.asset, ...(message ? { message } : null) };
    }
    session.lastTransfer = {
      asset: transfer.asset,
      kind: transfer.kind,
      ok,
      ...(ok || message === undefined ? null : { message }),
    };
    if (flight.kind === 'stage' && ok) session.assets.add(transfer.asset);
    if (flight.kind === 'stage' && !ok) session.assets.delete(transfer.asset);
  }

  function transferReplay(session: Session, record: UploadRecord | PreviewRecord) {
    const result = record.response;
    if (result.status === 'ok' || result.status === 'failed') return result;
    const asset = session.inFlight?.transfer?.asset;
    return asset && transfers.available(session.id, asset) ? result : { status: 'pending' as const };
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
    if (!probe?.acked) return;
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
      ...(session.lastTransfer ? { lastTransfer: session.lastTransfer } : null),
    };
  }

  function guard(sessionId: string, grant: Grant, capability: string, unsupported: string, now: number) {
    const session = sessions.get(sessionId);
    if (!session || session.accountId !== grant.accountId || expireSession(session, now)) {
      return { kind: 'result' as const, result: unavailable() };
    }
    if (!session.capabilities.includes(capability)) {
      return { kind: 'result' as const, result: { status: 'rejected' as const, message: unsupported } };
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
    return { kind: 'session' as const, session };
  }

  function liveWaiter(session: Session, now: number) {
    const waiter = session.waitingPoll;
    if (!waiter || !waiter.active || now >= waiter.expiresAt) {
      if (waiter && now >= waiter.expiresAt && session.waitingPoll === waiter) {
        session.waitingPoll = null;
        waiter.active = false;
        resolve(waiter.deferred, null);
      }
      if (session.ready) session.ready = null;
      return null;
    }
    return waiter;
  }

  function hasReadiness(session: Session, grant: Grant, token: string, now: number) {
    const waiter = liveWaiter(session, now);
    const ready = session.ready;
    if (
      !waiter
      || !ready
      || ready.waiter !== waiter
      || ready.grantId !== grant.id
      || ready.token !== token
      || now >= ready.expiresAt
    ) {
      if (ready && (ready.waiter !== session.waitingPoll || now >= ready.expiresAt)) session.ready = null;
      return false;
    }
    return true;
  }

  function awaitFlight(
    session: Session,
    flight: InFlight,
    messages: { readonly timeout: string; readonly closed: string },
  ) {
    return Effect.gen(function*() {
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
        return { status: 'unknown' as const, message: messages.timeout };
      }
      if (!outcome.value.ok) return { status: 'unknown' as const, message: messages.closed };
      return outcome.value.result;
    });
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
      if (existing && !expireSession(existing, now)) {
        if (existing.loginId !== loginId) return empty(409);
        // A lost connect reply or DELETE can strand this login's previous session.
        closeSession(existing);
      }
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
        pairingNotice: false,
        capabilities: body.images === true
          ? [...agentCapabilities, ...imageCapabilities]
          : [...agentCapabilities],
        lastSeen: now,
        lastActivity: now,
        grantId: null,
        approval: null,
        probe: null,
        ready: null,
        waitingPoll: null,
        inFlight: null,
        requests: new Map(),
        assets: new Set(),
        lastTransfer: null,
        stages: 0,
        closed: false,
      };
      const pairing = options.pair(accountId, sessionId);
      sessions.set(sessionId, session);
      accounts.set(accountId, session);
      return reply({ sessionId, ...pairing });
    });
  });

  function paired(sessionId: string) {
    const session = sessions.get(sessionId);
    if (!session || session.version === 1 || session.grantId || session.approval) return;
    session.pairingNotice = !deliverWaiting(session, { kind: 'paired' });
  }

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
        session.pairingNotice = false;
        session.approval.delivered = true;
        deliverWaiting(session, approvalCommand(session.approval));
      } else if (session.pairingNotice) {
        session.pairingNotice = false;
        deliverWaiting(session, { kind: 'paired' });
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
        if (flight.transfer) {
          settleTransfer(session, flight, false, 'The transfer expired before the phone replied.');
          return 409;
        }
        closeSession(session);
        return 409;
      }
      const allowed = flight.kind === 'read' || flight.kind === 'stage' || flight.kind === 'preview'
        ? result.status === 'ok' || result.status === 'failed'
        : result.status === 'applied' || result.status === 'failed';
      if (!allowed) return 400;
      session.inFlight = null;
      if (flight.kind === 'update' || flight.kind === 'create') {
        const record = session.requests.get(requestId);
        if (record && record.kind === flight.kind) {
          record.done = true;
          record.result = result;
        }
      }
      if (flight.transfer) {
        settleTransfer(session, flight, result.status === 'ok', result.message);
      }
      resolve(flight.deferred, { ok: true, result });
      return 204;
    }

    const previous = session.requests.get(requestId);
    if ((previous?.kind === 'upload' || previous?.kind === 'preview')
      && (previous.response.status === 'failed' || previous.response.status === 'ok')) return 204;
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
      const guarded = guard(
        decoded.success.sessionId,
        grant,
        'get_widget_settings',
        'Reading widget settings is not supported.',
        now,
      );
      if (guarded.kind === 'result') return guarded;
      const { session } = guarded;
      if (session.inFlight || session.probe) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      const waiter = liveWaiter(session, now);
      if (!waiter || session.ready?.waiter !== waiter) {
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
    return yield* awaitFlight(prepared.session, prepared.flight, {
      timeout: 'The phone did not reply. Reconnect before reading again.',
      closed: 'The session ended before the phone replied.',
    });
  });

  const updateWidgetSettings = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(updateWidgetSettingsArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const input: UpdateWidgetSettingsArgs = decoded.success;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const guarded = guard(
        input.sessionId,
        grant,
        'update_widget_settings',
        'Updating widget settings is not supported.',
        now,
      );
      if (guarded.kind === 'result') return guarded;
      const { session } = guarded;
      const previous = session.requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== 'update' || !samePatch(previous.patch, input.patch)) {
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
      if (
        input.patch.theme !== undefined
        && !Schema.is(palette)(input.patch.theme)
        && !session.capabilities.includes('create_character')
      ) {
        return {
          kind: 'result' as const,
          result: { status: 'rejected' as const, message: 'Custom characters are not supported by this phone.' },
        };
      }
      if (session.requests.size >= maxRequests) {
        return { kind: 'result' as const, result: { status: 'rejected' as const, message: 'Session edit limit reached. Reconnect to continue.' } };
      }
      if (!hasReadiness(session, grant, input.readinessToken, now)) {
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
      session.requests.set(requestId, { kind: 'update', requestId, patch, done: false });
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
    return yield* awaitFlight(prepared.session, prepared.flight, {
      timeout: 'The edit may not have been applied. Reconnect and read back the settings before trying again.',
      closed: 'The session ended after dispatch. Reconnect and read back the settings before trying again.',
    });
  });

  const beginCharacterUpload = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(startAssetArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const input: StartAssetArgs = decoded.success;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const guarded = guard(
        input.sessionId,
        grant,
        'begin_character_upload',
        'Uploading character artwork is not supported.',
        now,
      );
      if (guarded.kind === 'result') return guarded;
      const { session } = guarded;
      const previous = session.requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== 'upload') {
          return {
            kind: 'result' as const,
            result: {
              status: 'rejected' as const,
              reason: 'request_id_conflict' as const,
              message: 'Request ID was reused with different content.',
            },
          };
        }
        return { kind: 'result' as const, result: transferReplay(session, previous) };
      }
      if (session.inFlight) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      if (session.stages >= maxStages) {
        return {
          kind: 'result' as const,
          result: {
            status: 'rejected' as const,
            message: `This session can stage ${maxStages} images. End the session to start over.`,
          },
        };
      }
      if (session.requests.size >= maxRequests) {
        return { kind: 'result' as const, result: { status: 'rejected' as const, message: 'Session limit reached. Reconnect to continue.' } };
      }
      if (!hasReadiness(session, grant, input.readinessToken, now)) {
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before uploading.' },
        };
      }
      const opened = transfers.open(session.id, 'portrait');
      if (!opened) return { kind: 'result' as const, result: { status: 'busy' as const } };
      const requestId = input.requestId;
      const deadline = now + transferTimeoutMs;
      const flight: InFlight = {
        requestId,
        kind: 'stage',
        deadline,
        transfer: { asset: opened.asset, kind: 'portrait' },
        deferred: Deferred.makeUnsafe<InFlightOutcome>(),
      };
      const response: UploadResponse = {
        status: 'upload',
        asset: opened.asset,
        uploadUrl: transferUrl(opened.uploadToken),
      };
      session.stages += 1;
      session.requests.set(requestId, { kind: 'upload', response });
      session.lastActivity = now;
      session.inFlight = flight;
      const delivered = deliverWaiting(session, {
        kind: 'stage',
        requestId,
        deadline,
        asset: opened.asset,
        downloadToken: opened.downloadToken,
      });
      if (!delivered) {
        transfers.close(session.id);
        session.inFlight = null;
        session.requests.delete(requestId);
        session.stages -= 1;
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before uploading.' },
        };
      }
      return { kind: 'result' as const, result: response };
    });
    return prepared.result;
  });

  const createCharacter = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(createCharacterArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const input: CreateCharacterArgs = decoded.success;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const guarded = guard(
        input.sessionId,
        grant,
        'create_character',
        'Creating custom characters is not supported.',
        now,
      );
      if (guarded.kind === 'result') return guarded;
      const { session } = guarded;
      const params: CreateParams = {
        name: input.name,
        palette: input.palette,
        waiting: input.waiting,
        ...(input.happy === undefined ? null : { happy: input.happy }),
      };
      const previous = session.requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== 'create' || !sameCreate(previous.params, params)) {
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
      if (session.requests.size >= maxRequests) {
        return { kind: 'result' as const, result: { status: 'rejected' as const, message: 'Session limit reached. Reconnect to continue.' } };
      }
      const required = params.happy === undefined || params.happy === params.waiting
        ? [params.waiting]
        : [params.waiting, params.happy];
      if (!required.every((asset) => session.assets.has(asset))) {
        return {
          kind: 'result' as const,
          result: {
            status: 'rejected' as const,
            reason: 'not_staged' as const,
            message: 'Upload each portrait and confirm it with get_connection_status before creating the character.',
          },
        };
      }
      if (!hasReadiness(session, grant, input.readinessToken, now)) {
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before creating the character.' },
        };
      }
      const requestId = input.requestId;
      const deadline = now + replyTimeoutMs;
      const flight: InFlight = {
        requestId,
        kind: 'create',
        deadline,
        deferred: Deferred.makeUnsafe<InFlightOutcome>(),
      };
      session.requests.set(requestId, { kind: 'create', requestId, params, done: false });
      session.lastActivity = now;
      session.inFlight = flight;
      const delivered = deliverWaiting(session, {
        kind: 'create',
        requestId,
        deadline,
        name: params.name,
        palette: params.palette,
        waiting: params.waiting,
        ...(params.happy === undefined ? null : { happy: params.happy }),
      });
      if (!delivered) {
        session.inFlight = null;
        session.requests.delete(requestId);
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before creating the character.' },
        };
      }
      return { kind: 'flight' as const, session, flight, required };
    });
    if (prepared.kind === 'result') return prepared.result;
    const result = yield* awaitFlight(prepared.session, prepared.flight, {
      timeout: 'The phone did not reply. Reconnect and check the character list before trying again.',
      closed: 'The session ended after dispatch. Reconnect and check the character list before trying again.',
    });
    if (result.status === 'applied') {
      yield* Effect.sync(() => {
        for (const asset of prepared.required) prepared.session.assets.delete(asset);
      });
    }
    return result;
  });

  const previewWidget = Effect.fnUntraced(function*(grant: Grant, args: unknown) {
    const decoded = yield* Effect.result(
      Schema.decodeUnknownEffect(previewWidgetArgs, { onExcessProperty: 'error' })(args),
    );
    if (Result.isFailure(decoded)) return rejectedArguments;
    const input = decoded.success;
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      const guarded = guard(
        input.sessionId,
        grant,
        'preview_widget',
        'Rendering widget previews is not supported.',
        now,
      );
      if (guarded.kind === 'result') return guarded;
      const { session } = guarded;
      const previous = session.requests.get(input.requestId);
      if (previous) {
        if (previous.kind !== 'preview' || previous.params.theme !== input.theme
          || previous.params.transparency !== input.transparency || previous.params.happy !== input.happy) {
          return {
            kind: 'result' as const,
            result: {
              status: 'rejected' as const,
              reason: 'request_id_conflict' as const,
              message: 'Request ID was reused with different content.',
            },
          };
        }
        return { kind: 'result' as const, result: transferReplay(session, previous) };
      }
      if (session.inFlight) {
        return { kind: 'result' as const, result: { status: 'busy' as const } };
      }
      if (session.requests.size >= maxRequests) {
        return { kind: 'result' as const, result: { status: 'rejected' as const, message: 'Session limit reached. Reconnect to continue.' } };
      }
      if (!hasReadiness(session, grant, input.readinessToken, now)) {
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before rendering a preview.' },
        };
      }
      const opened = transfers.open(session.id, 'preview');
      if (!opened) return { kind: 'result' as const, result: { status: 'busy' as const } };
      const requestId = input.requestId;
      const deadline = now + transferTimeoutMs;
      const flight: InFlight = {
        requestId,
        kind: 'preview',
        deadline,
        transfer: { asset: opened.asset, kind: 'preview' },
        deferred: Deferred.makeUnsafe<InFlightOutcome>(),
      };
      const response: PreviewResponse = {
        status: 'preview',
        downloadUrl: transferUrl(opened.downloadToken),
      };
      const { theme, transparency, happy } = input;
      session.requests.set(requestId, { kind: 'preview', params: { theme, transparency, happy }, response });
      session.lastActivity = now;
      session.inFlight = flight;
      const delivered = deliverWaiting(session, {
        kind: 'preview',
        requestId,
        deadline,
        theme,
        transparency,
        happy,
        uploadToken: opened.uploadToken,
      });
      if (!delivered) {
        transfers.close(session.id);
        session.inFlight = null;
        session.requests.delete(requestId);
        return {
          kind: 'result' as const,
          result: { status: 'recheck_required' as const, message: 'Call get_connection_status again before rendering a preview.' },
        };
      }
      return { kind: 'result' as const, result: response };
    });
    return prepared.result;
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
      case 'begin_character_upload':
        return Effect.runPromise(beginCharacterUpload(grant, args));
      case 'create_character':
        return Effect.runPromise(createCharacter(grant, args));
      case 'preview_widget':
        return Effect.runPromise(previewWidget(grant, args));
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
          for (const session of sessions.values()) {
            expireSession(session, now);
          }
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

  return { phone, tool, revoke, disconnect, paired, dispose };
}
