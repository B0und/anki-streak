// The Google client loads only after Blood asks for a credential. Google owns the
// account chooser. Neither the ID credential nor the service token enters Wasm.
async function googleCredential({ nonce, webClientId }, signal) {
  if (!window.google?.accounts?.id) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.referrerPolicy = "strict-origin";
      script.onload = resolve;
      script.onerror = reject;
      signal.addEventListener("abort", reject, { once: true });
      document.head.append(script);
    });
  }
  signal.throwIfAborted();
  const id = window.google.accounts.id;
  return new Promise((resolve) => {
    const cancel = () => {
      resolve({ error: "cancelled" });
      id.cancel();
    };
    signal.addEventListener("abort", cancel, { once: true });
    const finish = (result) => {
      signal.removeEventListener("abort", cancel);
      resolve(result);
    };
    id.initialize({
      client_id: webClientId, nonce, auto_select: false,
      callback: ({ credential }) => finish({ token: credential }),
    });
    id.prompt((moment) => {
      if (moment.isNotDisplayed()) finish({ error: "noProvider" });
      else if (moment.isSkippedMoment() || (moment.isDismissedMoment() && moment.getDismissedReason() !== "credential_returned")) {
        finish({ error: "cancelled" });
      }
    });
  });
}

function send(path, method, headers, body, signal, keepalive = false) {
  return fetch(new URL(path, location.origin), {
    method, headers, body: body || undefined, mode: "same-origin", credentials: "omit",
    cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal, keepalive,
  });
}

export function service() {
  const available = location.protocol === "https:" ||
    (location.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  let token = "";
  let session = new AbortController();
  let poll;

  function clear() {
    token = "";
    session.abort();
    session = new AbortController();
    return { status: 200 };
  }

  const exchange = "/v1/auth/google";
  const contentType = { "Content-Type": "application/json" };
  async function credential(challenge) {
    if (!available) return { error: "unsupported" };
    const { signal } = session;
    const prompt = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    const result = await googleCredential(challenge, prompt).catch(() => ({ error: "noProvider" }));
    if (!result.token) return { error: result.error || "cancelled" };
    const bytes = JSON.stringify({ nonce: challenge.nonce, token: result.token });
    const res = await send(exchange, "POST", contentType, bytes, AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
    if (!res.ok) return { status: res.status };
    const data = await res.json();
    signal.throwIfAborted();
    if (typeof data?.token !== "string" || !data.token) return { error: "unavailable" };
    token = data.token;
    return { status: 200 };
  }

  async function request({ method, path, body, auth, sessionId }) {
    if (!available || !path.startsWith("/v1/") || path === exchange ||
        new URL(path, location.origin).pathname !== path || !["POST", "PUT", "DELETE", "GET"].includes(method)) {
      return { error: "unsupported" };
    }
    const headers = new Headers(body ? contentType : undefined);
    if (auth) {
      if (!token) return { status: 401 };
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (sessionId) headers.set("x-agent-session", sessionId);
    const long = path === "/v1/agent/next";
    const close = path === "/v1/agent/session" && method === "DELETE";
    if (long || close) poll?.abort();
    const signals = [AbortSignal.timeout(long ? 45_000 : 12_000)];
    if (!close) signals.push(session.signal);
    if (long) {
      poll = new AbortController();
      signals.push(poll.signal);
    }
    const res = await send(path, method, headers, body, AbortSignal.any(signals), close);
    return { status: res.status, body: await res.text() };
  }

  return { available, request, credential, clear };
}
