import { EV, QUAD_CLIP_INDEX, QUAD_OVERLAY, QUAD_OVERLAY_BAND_SHIFT, STRIDE } from "./abi.js";
import { decodeHalf, readClipSlot } from "./render.js";
import { service } from "./service.js";

const key = "anki-streak.blood";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const color = (rgb) => `#${rgb.toString(16).padStart(6, "0")}`;

// These envelopes are produced by std.json.encode in the bundled Wasm, never by HTTP or storage.
function fromBlood(text) {
  // oxlint-disable-next-line repo-policy/prefer-schema-json -- This standalone browser host has only the typed Blood wire format.
  return JSON.parse(text);
}

function clock() {
  const now = new Date();
  return {
    at: now.getTime(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    offset: -now.getTimezoneOffset() * 60_000, changes: 0,
  };
}

function settings() {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    // Browsers can deny storage. Saves report the failure to Blood.
    return "";
  }
}

// A touch drag becomes the same content-motion event as a wheel. Coordinates
// and deltas use Blood's sixteenths of a point. Cancel the press before scrolling.
function enableTouch({ surface, listen, send, readPoint, dispatchScroll }) {
  let drag;
  listen(surface, "pointerdown", (e) => {
    if (e.pointerType !== "touch" || !e.isPrimary || e.target.tagName === "INPUT") return;
    const start = readPoint(e);
    if (start) drag = { start, id: e.pointerId, y: start[1], scrolling: false };
  });
  listen(surface, "pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const point = readPoint(e);
    if (!point) return;
    const delta = point[1] - drag.y;
    if (!drag.scrolling) {
      const horizontal = Math.abs(point[0] - drag.start[0]);
      if (Math.max(horizontal, Math.abs(delta)) < 6 * 16) return;
      // Horizontal drags belong to the scene (for example a slider).
      if (horizontal > Math.abs(delta)) {
        drag = undefined;
        return;
      }
      send(EV.blur);
      drag.scrolling = true;
    }
    drag.y = point[1];
    dispatchScroll(drag.start, 0, delta);
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    listen(surface, event, (e) => { if (drag?.id === e.pointerId) drag = undefined; });
  }
}

export function connect(host, wasm, handle, guard, buffer) {
  const { surface, send, listen, failRuntime } = host;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const controller = new AbortController();
  const { signal } = controller;
  const account = service();
  const widget = new URLSearchParams(location.search).has("widget");
  const environment = () => ({ dark: dark.matches, ru: /^ru\b/i.test(navigator.language) });
  let keyboard;

  function dispatch(event, data = {}) {
    if (signal.aborted) return;
    try {
      guard(() => {
        const message = widget ? { settings: settings(), ...environment() } : { event, ...data };
        const bytes = encoder.encode(JSON.stringify({ ...message, clock: clock() }));
        const input = buffer(bytes.length);
        input.set(bytes);
        if (!wasm.streak_event(handle, widget, input.byteOffset, input.length)) throw new Error("Rejected host event");
      });
      if (event !== "start") send();
    } catch (error) {
      failRuntime(error, true);
    }
  }

  function read(plane) {
    const size = plane(handle, 0, 0);
    if (!size) return [];
    const ptr = buffer(size).byteOffset;
    if (plane(handle, ptr, size) !== size) throw new Error("Incomplete host message");
    return fromBlood(decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, size)));
  }

  async function perform(op, body) {
    switch (op) {
      case "save":
        try {
          localStorage.setItem(key, body);
          return { status: 200 };
        } catch {
          return { error: "storageError" };
        }
      case "anki": {
        const res = await fetch("http://127.0.0.1:8765/", {
          method: "POST", body, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
          signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        });
        return res.ok ? { body: await res.text() } : { error: "unavailable" };
      }
      case "notifyPermission":
        if (!window.Notification) return { error: "unsupported" };
        return await Notification.requestPermission() === "granted" ? {} : { error: "permission" };
      case "notify": {
        if (window.Notification?.permission !== "granted") return { error: "permission" };
        const { title, text } = fromBlood(body);
        const options = { body: text, icon: "icon.png" };
        try {
          new Notification(title, options);
        } catch {
          // Mobile browsers can require persistent notifications.
          if (!navigator.serviceWorker) return { error: "unsupported" };
          await navigator.serviceWorker.register("notify.js");
          await (await navigator.serviceWorker.ready).showNotification(title, options);
        }
        return {};
      }
      case "share":
        if (navigator.share) await navigator.share({ text: body });
        else await navigator.clipboard.writeText(body);
        return {};
      case "copy":
        await navigator.clipboard.writeText(body);
        return {};
      case "open":
        if (body !== "widget") return { error: "unsupported" };
        window.open("?widget", "_blank", "noopener,noreferrer");
        return {};
      case "credential": return account.credential(fromBlood(body));
      case "api": return account.request(fromBlood(body));
      case "clear": return account.clear();
      default: return { error: "unsupported" };
    }
  }

  function request({ op, id, body }) {
    if (op === "controls") {
      const { lang, ink, accent, size, inputMode, enterKeyHint } = fromBlood(body);
      document.documentElement.lang = lang;
      surface.style.setProperty("--ink", color(ink));
      surface.style.setProperty("--accent", color(accent));
      surface.style.setProperty("--size", `${size}px`);
      keyboard = { inputMode, enterKeyHint };
      return;
    }
    if (op === "clock") {
      queueMicrotask(() => dispatch("tick"));
      return;
    }
    // Start gesture-sensitive calls synchronously. All replies wait for this frame to finish.
    void perform(op, body).catch(() => ({ error: "unavailable" })).then((result) => {
      if (id) dispatch("reply", { id, error: "", body: "", ...result });
      else if (op === "save" && result.error) dispatch("storageError");
    });
  }

  const assets = guard(() => read(wasm.streak_assets));
  const images = new Map();
  function load(id) {
    if (!images.has(id) && assets[id - 1]) {
      const img = new Image();
      img.onload = () => { if (!signal.aborted) send(); };
      img.src = `art/${assets[id - 1]}.webp`;
      images.set(id, img);
    }
    return images.get(id);
  }

  if (widget) {
    listen(window, "storage", (e) => {
      if (e.key === key || e.key === null) dispatch("changed");
    });
  }
  dispatch("start", {
    ...environment(), settings: settings(), access: "ready", social: account.available, account: false, origin: location.origin,
  });
  listen(dark, "change", () => dispatch("environment", environment()));
  listen(window, "languagechange", () => dispatch("environment", environment()));
  listen(document, "visibilitychange", () => {
    dispatch(document.hidden ? "pause" : "resume", environment());
  });
  listen(surface, "focusin", (e) => {
    if (e.target.tagName === "INPUT") Object.assign(e.target, keyboard);
  });
  listen(surface, "keydown", (e) => {
    if (e.target.tagName !== "INPUT" || e.key !== "Enter" || e.isComposing || e.target.isComposing?.() ||
        e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    try {
      if (guard(() => wasm.streak_submit(handle))) send();
    } catch (error) {
      failRuntime(error, true);
    }
  });
  enableTouch(host);

  return {
    close() {
      controller.abort();
      account.clear();
    },
    flush() {
      for (const req of read(wasm.streak_requests)) request(req);
    },
    // 0.0.25 exports ImageInst but its browser renderer consumes only shapes
    // and labels. Insert full-UV images in the matching clipped label band.
    images(runs, bytes, clips, count) {
      const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const sprites = [];
      for (let p = 0; p < data.byteLength; p += STRIDE.image) {
        const image = load(data.getUint32(p + 56, true));
        if (!image?.naturalWidth) continue;
        const flags = data.getUint32(p + 60, true);
        const [x, y, w, h] = new Float32Array(bytes.buffer, bytes.byteOffset + p, 4);
        const clip = flags & QUAD_CLIP_INDEX ? readClipSlot(clips, count, flags >>> 16)
          : { rect: new Float32Array(bytes.buffer, bytes.byteOffset + p + 16, 4) };
        sprites.push({
          image, x, y, w, h, bounds: clip.rect, radii: clip.radii,
          alpha: decodeHalf(data.getUint16(p + 54, true)), overlay: !!(flags & QUAD_OVERLAY),
          band: (flags >>> QUAD_OVERLAY_BAND_SHIFT) & 255,
        });
      }
      runs.unshift(...sprites);
    },
  };
}
