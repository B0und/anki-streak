import { randomBytes } from 'node:crypto';

import { Clock, Deferred, Duration, Effect, Exit, Result, Schema, Scope } from 'effect';

import { agentPolicy } from '../src/agentPolicy';

export type TransferKind = 'portrait' | 'preview';

export type TransferTicket = {
  readonly asset: string;
  readonly uploadToken: string;
  readonly downloadToken: string;
};

export type AgentTransfers = {
  open(sessionId: string, kind: TransferKind): TransferTicket | null;
  handle(request: Request): Promise<Response>;
  available(sessionId: string, asset: string): boolean;
  close(sessionId: string): void;
  dispose(): void;
};

type StreamEvent =
  | { readonly kind: 'chunk'; readonly chunk: Uint8Array }
  | { readonly kind: 'end' }
  | { readonly kind: 'aborted' };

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
  producerDone: boolean;
  slot: Uint8Array | null;
  consumerWaiter: Deferred.Deferred<StreamEvent, never> | null;
  producerWaiter: Deferred.Deferred<void, never> | null;
  readonly cleanups: Array<() => void>;
};

class BodyReadError extends Schema.TaggedError<BodyReadError>()('BodyReadError', {}) {}

export const transferPrefix = '/v1/transfer/';
const maxLiveTransfers = 8;

const sweepIntervalMs = 1000;

const noStore = {
  'cache-control': 'no-store, no-cache, must-revalidate',
  pragma: 'no-cache',
} as const;

function resolve<A>(deferred: Deferred.Deferred<A, never>, value: A) {
  Deferred.doneUnsafe(deferred, Effect.succeed(value));
}

function empty(status: number, headers?: Record<string, string>) {
  return new Response(null, { status, headers: headers ? { ...noStore, ...headers } : noStore });
}

function newAsset() {
  return randomBytes(24).toString('base64url');
}

function newToken() {
  return randomBytes(32).toString('base64url');
}

export function makeTransfers(): AgentTransfers {
  const transfers = new Map<string, Transfer>();
  const uploads = new Map<string, Transfer>();
  const downloads = new Map<string, Transfer>();
  const scope = Scope.makeUnsafe();
  let disposed = false;

  function wakeConsumer(transfer: Transfer) {
    const waiter = transfer.consumerWaiter;
    if (!waiter) return;
    if (transfer.aborted) {
      transfer.consumerWaiter = null;
      resolve(waiter, { kind: 'aborted' as const });
      return;
    }
    if (transfer.slot !== null) {
      const chunk = transfer.slot;
      transfer.slot = null;
      transfer.consumerWaiter = null;
      resolve(waiter, { kind: 'chunk' as const, chunk });
      wakeProducer(transfer);
      return;
    }
    if (transfer.producerDone) {
      transfer.consumerWaiter = null;
      resolve(waiter, { kind: 'end' as const });
    }
  }

  function wakeProducer(transfer: Transfer) {
    const waiter = transfer.producerWaiter;
    if (!waiter) return;
    if (transfer.aborted || transfer.slot === null) {
      transfer.producerWaiter = null;
      resolve(waiter, undefined);
    }
  }

  function settle(transfer: Transfer, ok: boolean) {
    if (transfer.settled) return;
    transfer.settled = true;
    if (transfers.get(transfer.sessionId) === transfer) transfers.delete(transfer.sessionId);
    if (uploads.get(transfer.uploadToken) === transfer) uploads.delete(transfer.uploadToken);
    if (downloads.get(transfer.downloadToken) === transfer) downloads.delete(transfer.downloadToken);
    for (const cleanup of transfer.cleanups) cleanup();
    transfer.cleanups.length = 0;
    resolve(transfer.completed, ok);
  }

  function abortTransfer(transfer: Transfer) {
    if (transfer.aborted || transfer.settled) return;
    transfer.aborted = true;
    transfer.producerDone = true;
    transfer.slot = null;
    wakeConsumer(transfer);
    wakeProducer(transfer);
    settle(transfer, false);
  }

  function finishUpload(transfer: Transfer) {
    if (transfer.aborted || transfer.settled) return;
    transfer.producerDone = true;
    wakeConsumer(transfer);
  }

  function finishDownload(transfer: Transfer) {
    if (transfer.aborted) return;
    settle(transfer, true);
  }

  async function writeChunk(transfer: Transfer, chunk: Uint8Array): Promise<boolean> {
    while (!transfer.aborted && transfer.slot !== null) {
      const waiter = Deferred.makeUnsafe<void, never>();
      transfer.producerWaiter = waiter;
      await Effect.runPromise(Deferred.await(waiter));
    }
    if (transfer.aborted || transfer.settled) return false;
    transfer.slot = chunk;
    wakeConsumer(transfer);
    return true;
  }

  function readChunk(transfer: Transfer): Promise<StreamEvent> {
    if (transfer.aborted) return Promise.resolve({ kind: 'aborted' });
    if (transfer.slot !== null) {
      const chunk = transfer.slot;
      transfer.slot = null;
      wakeProducer(transfer);
      return Promise.resolve({ kind: 'chunk', chunk });
    }
    if (transfer.producerDone) return Promise.resolve({ kind: 'end' });
    const waiter = Deferred.makeUnsafe<StreamEvent, never>();
    transfer.consumerWaiter = waiter;
    return Effect.runPromise(Deferred.await(waiter));
  }

  function watchAbort(transfer: Transfer, signal: AbortSignal) {
    if (signal.aborted) {
      abortTransfer(transfer);
      return () => {};
    }
    const onAbort = () => abortTransfer(transfer);
    signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    transfer.cleanups.push(cleanup);
    return cleanup;
  }

  function sweepExpired(now: number) {
    for (const transfer of transfers.values()) {
      if (now >= transfer.expiresAt) abortTransfer(transfer);
    }
  }

  function uniqueToken() {
    for (;;) {
      const token = newToken();
      if (!uploads.has(token) && !downloads.has(token)) return token;
    }
  }

  function uniqueAsset() {
    for (;;) {
      const asset = newAsset();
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

  function open(sessionId: string, kind: TransferKind): TransferTicket | null {
    if (disposed || typeof sessionId !== 'string' || sessionId.length === 0) return null;
    if (kind !== 'portrait' && kind !== 'preview') return null;
    const now = Effect.runSync(Clock.currentTimeMillis);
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
      producerDone: false,
      slot: null,
      consumerWaiter: null,
      producerWaiter: null,
      cleanups: [],
    };
    transfers.set(sessionId, transfer);
    uploads.set(uploadToken, transfer);
    downloads.set(downloadToken, transfer);
    return { asset, uploadToken, downloadToken };
  }

  function available(sessionId: string, asset: string) {
    const current = transfers.get(sessionId);
    return current?.asset === asset && current.expiresAt > Effect.runSync(Clock.currentTimeMillis)
      && !(current.kind === 'portrait' ? current.uploadClaimed : current.downloadClaimed);
  }

  function close(sessionId: string) {
    const transfer = transfers.get(sessionId);
    if (transfer) abortTransfer(transfer);
  }

  const upload = Effect.fnUntraced(function*(request: Request, token: string) {
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      if (disposed) return { kind: 'response' as const, response: empty(503) };
      const transfer = uploads.get(token);
      if (!transfer) {
        return { kind: 'response' as const, response: empty(downloads.has(token) ? 405 : 404) };
      }
      if (transfer.settled || transfer.aborted) {
        return { kind: 'response' as const, response: empty(410) };
      }
      if (now >= transfer.expiresAt) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(410) };
      }
      if (transfer.uploadClaimed) {
        return { kind: 'response' as const, response: empty(409) };
      }
      const lengthHeader = request.headers.get('content-length');
      if (lengthHeader === null) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(411) };
      }
      const trimmed = lengthHeader.trim();
      if (!/^\d+$/.test(trimmed)) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(400) };
      }
      const length = Number(trimmed);
      if (!Number.isSafeInteger(length) || length < 1) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(400) };
      }
      if (length > transfer.maxBytes) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(413) };
      }
      const encoding = request.headers.get('content-encoding');
      if (encoding !== null && encoding.trim().toLowerCase() !== 'identity') {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(415) };
      }
      if (request.headers.has('transfer-encoding')) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(415) };
      }
      const body = request.body;
      if (body === null) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(400) };
      }
      if (request.signal.aborted) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(499) };
      }
      transfer.uploadClaimed = true;
      return { kind: 'accepted' as const, transfer, length, body };
    });
    if (prepared.kind === 'response') return prepared.response;
    const { transfer, length, body } = prepared;
    return yield* Effect.gen(function*() {
      const cleanup = watchAbort(transfer, request.signal);
      if (transfer.aborted) return empty(410);
      const reader = body.getReader();
      transfer.cleanups.push(() => {
        if (transfer.aborted) void reader.cancel().catch(() => undefined);
      });
      return yield* Effect.gen(function*() {
        let total = 0;
        for (;;) {
          const next = yield* Effect.result(Effect.tryPromise({
            try: () => reader.read(),
            catch: () => new BodyReadError(),
          }));
          if (Result.isFailure(next)) {
            abortTransfer(transfer);
            return empty(499);
          }
          const chunk = next.success;
          if (chunk.done) break;
          const value = chunk.value;
          if (value.byteLength === 0) continue;
          total += value.byteLength;
          if (total > transfer.maxBytes || total > length) {
            abortTransfer(transfer);
            void reader.cancel().catch(() => undefined);
            return empty(total > transfer.maxBytes ? 413 : 400);
          }
          if (transfer.aborted) {
            void reader.cancel().catch(() => undefined);
            return empty(410);
          }
          const accepted = yield* Effect.promise(() => writeChunk(transfer, value));
          if (!accepted) {
            void reader.cancel().catch(() => undefined);
            return empty(410);
          }
        }
        if (transfer.aborted) return empty(410);
        if (total === 0 || total !== length) {
          abortTransfer(transfer);
          return empty(400);
        }
        finishUpload(transfer);
        const success = yield* Deferred.await(transfer.completed);
        return empty(success ? 204 : 410);
      }).pipe(Effect.ensuring(Effect.sync(() => {
        cleanup();
        void reader.cancel().catch(() => undefined);
      })));
    });
  });

  const download = Effect.fnUntraced(function*(request: Request, token: string) {
    const now = yield* Clock.currentTimeMillis;
    const prepared = yield* Effect.sync(() => {
      if (disposed) return { kind: 'response' as const, response: empty(503) };
      const transfer = downloads.get(token);
      if (!transfer) {
        return { kind: 'response' as const, response: empty(uploads.has(token) ? 405 : 404) };
      }
      if (transfer.settled || transfer.aborted) {
        return { kind: 'response' as const, response: empty(410) };
      }
      if (now >= transfer.expiresAt) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(410) };
      }
      if (transfer.downloadClaimed) {
        return { kind: 'response' as const, response: empty(409) };
      }
      if (request.signal.aborted) {
        abortTransfer(transfer);
        return { kind: 'response' as const, response: empty(499) };
      }
      transfer.downloadClaimed = true;
      return { kind: 'accepted' as const, transfer };
    });
    if (prepared.kind === 'response') return prepared.response;
    const { transfer } = prepared;
    watchAbort(transfer, request.signal);
    if (transfer.aborted) return empty(410);
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const event = await readChunk(transfer);
        if (event.kind === 'chunk') {
          try {
            controller.enqueue(event.chunk);
          } catch {
            abortTransfer(transfer);
          }
        } else if (event.kind === 'end') {
          finishDownload(transfer);
          try {
            controller.close();
          } catch {
            abortTransfer(transfer);
          }
        } else {
          try {
            controller.error();
          } catch {
            // The response stream is already closed.
          }
        }
      },
      cancel() {
        abortTransfer(transfer);
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        ...noStore,
        'content-type': 'application/octet-stream',
        'x-content-type-options': 'nosniff',
      },
    });
  });

  function handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith(transferPrefix)) return Promise.resolve(empty(404));
      const token = url.pathname.slice(transferPrefix.length);
      if (!token || token.includes('/')) return Promise.resolve(empty(404));
      const method = request.method.toUpperCase();
      let effect: Effect.Effect<Response>;
      if (method === 'PUT') {
        effect = upload(request, token);
      } else if (method === 'GET') {
        effect = download(request, token);
      } else {
        return Promise.resolve(empty(405, { allow: 'GET, PUT' }));
      }
      return Effect.runPromise(effect, { signal: request.signal }).catch(() => {
        if (request.signal.aborted) return empty(499);
        return empty(500);
      });
    } catch {
      return Promise.resolve(empty(400));
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const transfer of transfers.values()) abortTransfer(transfer);
    transfers.clear();
    uploads.clear();
    downloads.clear();
    try {
      Effect.runSync(Scope.close(scope, Exit.void));
    } catch {
      // Finalizers run synchronously; a defect must not leak out of dispose.
    }
  }

  const sweep = Effect.forever(
    Effect.gen(function*() {
      yield* Effect.sleep(Duration.millis(sweepIntervalMs));
      const now = yield* Clock.currentTimeMillis;
      yield* Effect.sync(() => {
        if (disposed) return;
        sweepExpired(now);
      });
    }),
  ).pipe(Effect.ignore);
  Effect.runSync(Effect.provideService(Effect.forkScoped(sweep), Scope.Scope, scope));

  return { open, handle, available, close, dispose };
}
