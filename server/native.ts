import { resolve } from 'node:path';

export interface Settings {
  databasePath: string;
  url: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
}

export type Event = {
  kind?: string; method?: string; path?: string; body?: string; account?: string; login?: string;
  grant?: string; scope?: string; client?: string; session?: string; remote?: string;
  encoding?: string; length?: string; chunked?: boolean; peer?: number;
};

interface Answer {
  id: number;
  status: number;
  body: string;
  action: string;
  peer: number;
  stream?: ReadableStream<Uint8Array>;
}

interface Pending {
  request?: Request;
  resolve(answer: Answer): void;
  reject(error: Error): void;
}

// Each pending request is addressed by its private transport id. The application
// can answer a long poll when an entirely different request supplies its result.
export function connect(config: Settings) {
  return openProcess(process.env.STREAK_SERVER_BINARY ?? resolve('target/blood/streak-server'), {
    LEADERBOARD_DB: config.databasePath, LEADERBOARD_URL: config.url, GOOGLE_CLIENT_ID: config.googleClientId,
  });
}

export async function openProcess(processPath: string, env: Record<string, string> = {}) {
  const child = Bun.spawn([processPath], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit', env });
  const pending = new Map<number, Pending>();
  const streams = new Map<number, () => void>();
  let next = 0;
  let closed = false;
  function send(id: number, event: Event) {
    if (closed) throw new Error('Backend stopped');
    child.stdin.write(JSON.stringify({ id, ...event }) + '\n');
    child.stdin.flush();
  }
  function notify(event: Event) { if (!closed) send(0, event); }
  function finish(answer: Answer) {
    const call = pending.get(answer.id);
    pending.delete(answer.id);
    call?.resolve(answer);
  }
  function cancel(id: number) {
    notify({ kind: 'cancel', peer: id });
    finish({ id, action: '', body: '', peer: 0, status: 499 });
  }
  async function call(event: Event, request?: Request) {
    if (closed || pending.size >= 4096) throw new Error('Backend unavailable');
    const id = ++next;
    const abort = () => cancel(id);
    try {
      return await new Promise<Answer>((resolve, reject) => {
        pending.set(id, { request, resolve, reject });
        if (request?.signal.aborted) { abort(); return; }
        request?.signal.addEventListener('abort', abort, { once: true });
        send(id, event);
      });
    } finally {
      pending.delete(id);
      request?.signal.removeEventListener('abort', abort);
    }
  }

  // The actor grants a single matching GET/PUT pair. Backpressure comes from
  // the HTTP reader. Neither process stores or logs the transferred artwork.
  function pipe(answer: Answer) {
    const { id, peer } = answer;
    const download = pending.get(id)?.request;
    const reader = pending.get(peer)?.request?.body?.getReader();
    if (!reader || !download) {
      cancel(id);
      cancel(peer);
      void reader?.cancel().catch(() => {});
      return;
    }
    const length = Number(answer.body);
    let received = 0;
    function cleanup() {
      streams.delete(id);
      download!.signal.removeEventListener('abort', abort);
    }
    function abort() {
      if (!streams.has(id)) return;
      cleanup();
      notify({ kind: 'cancel', peer });
      void reader!.cancel().catch(() => {});
    }
    streams.set(id, abort);
    download.signal.addEventListener('abort', abort, { once: true });
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (!streams.has(id)) throw new Error('Transfer stopped');
          if (chunk.done) {
            if (received !== length) throw new Error('Truncated upload');
            cleanup();
            controller.close();
            notify({ kind: 'complete', peer });
          } else {
            received += chunk.value.length;
            if (received > length) throw new Error('Excess upload data');
            controller.enqueue(chunk.value);
          }
        } catch (error) {
          abort();
          controller.error(error);
        }
      },
      cancel: abort,
    });
    finish({ ...answer, stream });
  }
  const startup = Promise.withResolvers<Answer>();
  pending.set(0, startup);
  const tick = setInterval(() => notify({ kind: 'tick' }), 250);
  async function listen() {
    try {
      const decoder = new TextDecoder();
      let tail = '';
      for await (const bytes of child.stdout) {
        const lines = (tail + decoder.decode(bytes, { stream: true })).split('\n');
        tail = lines.pop() ?? '';
        for (const line of lines) {
          const answers: Answer[] = JSON.parse(line);
          for (const answer of answers) {
            if (answer.action === 'stream') pipe(answer);
            else {
              if (answer.action === 'abort') streams.get(answer.id)?.();
              finish(answer);
            }
          }
        }
      }
    } finally {
      closed = true;
      clearInterval(tick);
      for (const abort of streams.values()) abort();
      for (const caller of pending.values()) caller.reject(new Error('Native server disconnected'));
      pending.clear();
      child.stdin.end();
    }
  }
  const done = listen().catch(() => { child.kill(); });
  const ready = await startup.promise;
  if (ready.action !== 'ready') throw new Error('Native server failed to initialize');
  return {
    call, exited: child.exited, limits: JSON.parse(ready.body) as { maxBytesPerImage: number },
    async close() {
      clearInterval(tick);
      if (!closed) await child.stdin.end();
      await done;
      await child.exited;
    },
  };
}

export type Native = Awaited<ReturnType<typeof connect>>;
