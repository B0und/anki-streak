import { randomBytes } from 'node:crypto';

import { type Cause, Clock, Context, Deferred, Effect, Layer, Queue, Schedule, Schema, Stream } from 'effect';

import { agentPolicy } from '../src/agentPolicy';

export type TransferKind = 'portrait' | 'preview';

export type TransferTicket = {
  readonly asset: string;
  readonly uploadToken: string;
  readonly downloadToken: string;
};

export class AgentTransfers extends Context.Service<AgentTransfers, {
  open(sessionId: string, kind: TransferKind, now: number): TransferTicket | null;
  handle(request: Request): Promise<Response>;
  available(sessionId: string, asset: string, now: number): boolean;
  close(sessionId: string): void;
}>()('anki/server/AgentTransfers') {}

type Transfer = {
  readonly sessionId: string;
  readonly kind: TransferKind;
  readonly asset: string;
  readonly uploadToken: string;
  readonly downloadToken: string;
  readonly expiresAt: number;
  readonly maxBytes: number;
  readonly completed: Deferred.Deferred<boolean, never>;
  uploadClaimed: boolean;
  downloadClaimed: boolean;
  settled: boolean;
  aborted: boolean;
  readonly chunks: Queue.Queue<Uint8Array, Cause.Done>;
  readonly cleanups: Array<() => void>;
};

class TransferFailure extends Schema.TaggedError<TransferFailure>()('TransferFailure', {
  status: Schema.Literals([400, 410, 413, 499]),
}) {}

export const transferPrefix = '/v1/transfer/';
const maxLiveTransfers = 8;

const sweepIntervalMs = 1000;

const noStore = {
  'cache-control': 'no-store, no-cache, must-revalidate',
  pragma: 'no-cache',
} as const;

export const transferLayer = Layer.effect(AgentTransfers, Effect.gen(function*() {
  const transfers = new Map<string, Transfer>();
  const uploads = new Map<string, Transfer>();
  const downloads = new Map<string, Transfer>();
  let disposed = false;

  function settle(transfer: Transfer, ok: boolean) {
    if (transfer.settled) return;
    transfer.settled = true;
    if (transfers.get(transfer.sessionId) === transfer) transfers.delete(transfer.sessionId);
    if (uploads.get(transfer.uploadToken) === transfer) uploads.delete(transfer.uploadToken);
    if (downloads.get(transfer.downloadToken) === transfer) downloads.delete(transfer.downloadToken);
    for (const cleanup of transfer.cleanups) cleanup();
    transfer.cleanups.length = 0;
    Deferred.doneUnsafe(transfer.completed, Effect.succeed(ok));
  }

  function abortTransfer(transfer: Transfer) {
    if (transfer.aborted || transfer.settled) return;
    transfer.aborted = true;
    Queue.endUnsafe(transfer.chunks);
    Queue.shutdownUnsafe(transfer.chunks);
    settle(transfer, false);
  }

  function watchAbort(transfer: Transfer, signal: AbortSignal) {
    if (signal.aborted) {
      abortTransfer(transfer);
      return;
    }
    const onAbort = () => abortTransfer(transfer);
    signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    transfer.cleanups.push(cleanup);
  }

  function sweepExpired(now: number) {
    for (const transfer of transfers.values()) {
      if (now >= transfer.expiresAt) abortTransfer(transfer);
    }
  }

  function uniqueToken() {
    for (;;) {
      const token = randomBytes(32).toString('base64url');
      if (!uploads.has(token) && !downloads.has(token)) return token;
    }
  }

  function uniqueAsset() {
    for (;;) {
      const asset = randomBytes(24).toString('base64url');
      let taken = false;
      for (const transfer of transfers.values()) {
        if (transfer.asset === asset) {
          taken = true;
          break;
        }
      }
      if (!taken) return asset;
    }
  }

  function open(sessionId: string, kind: TransferKind, now: number): TransferTicket | null {
    if (disposed || typeof sessionId !== 'string' || sessionId.length === 0) return null;
    if (kind !== 'portrait' && kind !== 'preview') return null;
    sweepExpired(now);
    if (transfers.has(sessionId)) return null;
    if (transfers.size >= maxLiveTransfers) return null;
    const uploadToken = uniqueToken();
    const downloadToken = uniqueToken();
    const asset = uniqueAsset();
    const completed = Deferred.makeUnsafe<boolean, never>();
    const transfer: Transfer = {
      sessionId,
      kind,
      asset,
      uploadToken,
      downloadToken,
      expiresAt: now + agentPolicy.transferMs,
      maxBytes: kind === 'portrait' ? agentPolicy.maxPortraitBytes : agentPolicy.maxPreviewBytes,
      completed,
      uploadClaimed: false,
      downloadClaimed: false,
      settled: false,
      aborted: false,
      chunks: Effect.runSync(Queue.bounded<Uint8Array, Cause.Done>(1)),
      cleanups: [],
    };
    transfers.set(sessionId, transfer);
    uploads.set(uploadToken, transfer);
    downloads.set(downloadToken, transfer);
    return { asset, uploadToken, downloadToken };
  }

  function available(sessionId: string, asset: string, now: number) {
    const current = transfers.get(sessionId);
    return current?.asset === asset && current.expiresAt > now
      && !(current.kind === 'portrait' ? current.uploadClaimed : current.downloadClaimed);
  }

  function close(sessionId: string) {
    const transfer = transfers.get(sessionId);
    if (transfer) abortTransfer(transfer);
  }

  const upload = Effect.fn('Transfer.upload')(function*(request: Request, token: string) {
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      if (disposed) return 503;
      const transfer = uploads.get(token);
      if (!transfer) {
        return downloads.has(token) ? 405 : 404;
      }
      if (transfer.settled || transfer.aborted) {
        return 410;
      }
      if (now >= transfer.expiresAt) {
        abortTransfer(transfer);
        return 410;
      }
      if (transfer.uploadClaimed) {
        return 409;
      }
      const lengthHeader = request.headers.get('content-length');
      if (lengthHeader === null) {
        abortTransfer(transfer);
        return 411;
      }
      const trimmed = lengthHeader.trim();
      if (!/^\d+$/.test(trimmed)) {
        abortTransfer(transfer);
        return 400;
      }
      const length = Number(trimmed);
      if (!Number.isSafeInteger(length) || length < 1) {
        abortTransfer(transfer);
        return 400;
      }
      if (length > transfer.maxBytes) {
        abortTransfer(transfer);
        return 413;
      }
      const encoding = request.headers.get('content-encoding');
      if (encoding !== null && encoding.trim().toLowerCase() !== 'identity') {
        abortTransfer(transfer);
        return 415;
      }
      if (request.headers.has('transfer-encoding')) {
        abortTransfer(transfer);
        return 415;
      }
      const body = request.body;
      if (body === null) {
        abortTransfer(transfer);
        return 400;
      }
      if (request.signal.aborted) {
        abortTransfer(transfer);
        return 499;
      }
      transfer.uploadClaimed = true;
      return { transfer, length, body };
    });
    if (typeof prepared === 'number') return prepared;
    const { transfer, length, body } = prepared;
    watchAbort(transfer, request.signal);
    if (transfer.aborted) return 410;
    let total = 0;
    const consume = Stream.fromReadableStream({
      evaluate: () => body,
      onError: () => new TransferFailure({ status: 499 }),
    }).pipe(Stream.runForEach((chunk) => Effect.gen(function*() {
      if (!chunk.byteLength) return;
      total += chunk.byteLength;
      if (total > transfer.maxBytes) return yield* new TransferFailure({ status: 413 });
      if (total > length) return yield* new TransferFailure({ status: 400 });
      if (!(yield* Queue.offer(transfer.chunks, chunk))) return yield* new TransferFailure({ status: 410 });
    })));
    const completed = Deferred.await(transfer.completed);
    return yield* Effect.gen(function*() {
      yield* Effect.raceFirst(consume, completed);
      if (transfer.aborted) return 410;
      if (total !== length) return yield* new TransferFailure({ status: 400 });
      yield* Queue.end(transfer.chunks);
      return (yield* completed) ? 204 : 410;
    }).pipe(
      Effect.catchTag('TransferFailure', ({ status }) => Effect.succeed(status)),
      Effect.ensuring(Effect.sync(() => abortTransfer(transfer))),
    );
  });

  const download = Effect.fn('Transfer.download')(function*(request: Request, token: string) {
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      if (disposed) return 503;
      const transfer = downloads.get(token);
      if (!transfer) {
        return uploads.has(token) ? 405 : 404;
      }
      if (transfer.settled || transfer.aborted) {
        return 410;
      }
      if (now >= transfer.expiresAt) {
        abortTransfer(transfer);
        return 410;
      }
      if (transfer.downloadClaimed) {
        return 409;
      }
      if (request.signal.aborted) {
        abortTransfer(transfer);
        return 499;
      }
      transfer.downloadClaimed = true;
      return { transfer };
    });
    if (typeof prepared === 'number') return prepared;
    const { transfer } = prepared;
    watchAbort(transfer, request.signal);
    if (transfer.aborted) return 410;
    const stream = Stream.fromQueue(transfer.chunks).pipe(
      Stream.onEnd(Effect.gen(function*() {
        if (transfer.aborted) return yield* new TransferFailure({ status: 410 });
        settle(transfer, true);
      })),
      Stream.ensuring(Effect.sync(() => abortTransfer(transfer))),
      Stream.toReadableStream,
    );
    return new Response(stream, {
      status: 200,
      headers: {
        ...noStore,
        'content-type': 'application/octet-stream',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  const route = Effect.fn('Transfer.route')(function*(request: Request) {
    const url = URL.parse(request.url);
    if (!url) return 400;
    if (!url.pathname.startsWith(transferPrefix)) return 404;
    const token = url.pathname.slice(transferPrefix.length);
    if (!token || token.includes('/')) return 404;
    switch (request.method.toUpperCase()) {
      case 'PUT': return yield* upload(request, token);
      case 'GET': return yield* download(request, token);
      default: return new Response(null, { status: 405, headers: { ...noStore, allow: 'GET, PUT' } });
    }
  });

  function handle(request: Request) {
    return Effect.runPromise(route(request).pipe(
      Effect.map((result) => typeof result === 'number' ? new Response(null, { status: result, headers: noStore }) : result),
      Effect.tapCause(() => request.signal.aborted ? Effect.void : Effect.logError('Transfer request failed')),
    ), { signal: request.signal }).catch(() => new Response(null, { status: request.signal.aborted ? 499 : 500, headers: noStore }));
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const transfer of transfers.values()) abortTransfer(transfer);
    transfers.clear();
    uploads.clear();
    downloads.clear();
  }

  yield* Effect.addFinalizer(() => Effect.sync(dispose));
  yield* Effect.forkScoped(Clock.currentTimeMillis.pipe(
    Effect.tap((now) => Effect.sync(() => sweepExpired(now))),
    Effect.repeat(Schedule.spaced(sweepIntervalMs)),
  ));
  return AgentTransfers.of({ open, handle, available, close });
}));
