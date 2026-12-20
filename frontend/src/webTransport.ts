// Browser transport shim for `roat web` (headless Rust server).
//
// main.tsx imports this unconditionally; it installs a minimal
// `window.__TAURI_INTERNALS__` only when the server injected the
// `window.__ROAT_WEB__` marker and no Tauri runtime is present, so `invoke`
// becomes a POST to /rpc and `listen` is fed by one SSE stream from /events.
// App code is unchanged: the real `@tauri-apps/api` keeps calling through here.

const TOKEN_KEY = "roat_web_token";
const SSE_BASE_MS = 500;
const SSE_CAP_MS = 15_000;
const RPC_URL = "/rpc";

// The event object @tauri-apps/api hands to a `listen` handler; `once` uses
// `id` to unlisten, so dispatch must carry the registration id.
interface RoatEvent {
  event: string;
  id: number;
  payload: unknown;
}

type Callback = (event: RoatEvent) => void;

interface CallbackEntry {
  fn: Callback;
  once: boolean;
}

interface Registration {
  event: string;
  handlerId: number;
}

interface Internals {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  transformCallback: (callback: Callback, once?: boolean) => number;
  unregisterCallback: (id: number) => void;
  convertFileSrc: (path: string) => string;
  metadata: { currentWindow: { label: string }; currentWebview: { label: string } };
}

type RpcReply = { ok: true; value: unknown } | { ok: false; error: string };

declare global {
  interface Window {
    __ROAT_WEB__?: number;
  }
}

const callbacks = new Map<number, CallbackEntry>();
const registrations = new Map<number, Registration>();
let nextCallbackId = 0;
let stream: EventSource | null = null;
let retryTimer: number | null = null;
let retryAttempt = 0;
let token = "";
let eventsUrl = "/events";

function isReply(value: unknown): value is RpcReply {
  if (typeof value !== "object" || value === null) return false;
  const reply = value as { ok?: unknown; error?: unknown };
  return reply.ok === true || (reply.ok === false && typeof reply.error === "string");
}

async function rpc(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Roat-Token": token },
    body: JSON.stringify({ cmd, args: args ?? {} }),
  });
  const body: unknown = await res.json().catch(() => null);
  if (isReply(body)) {
    if (body.ok) return body.value;
    // Raw string: api.ts retries while String(e) === "core_busy".
    throw body.error;
  }
  throw `HTTP ${res.status}`;
}

function dropRegistration(eventId: number) {
  const reg = registrations.get(eventId);
  if (reg === undefined) return;
  registrations.delete(eventId);
  callbacks.delete(reg.handlerId);
}

async function invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  if (cmd === "plugin:event|listen") {
    const event = typeof args?.event === "string" ? args.event : "";
    const handlerId = typeof args?.handler === "number" ? args.handler : 0;
    registrations.set(handlerId, { event, handlerId });
    ensureStream();
    return handlerId;
  }
  if (cmd === "plugin:event|unlisten") {
    dropRegistration(typeof args?.eventId === "number" ? args.eventId : 0);
    return null;
  }
  // Window and notification plugins are windowless in a browser.
  if (cmd.startsWith("plugin:")) return 0;
  return rpc(cmd, args);
}

function dispatch(raw: string) {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return; // one malformed frame must not tear the stream down
  }
  if (typeof message !== "object" || message === null) return;
  const { event, payload } = message as { event?: unknown; payload?: unknown };
  if (typeof event !== "string") return;
  for (const [id, reg] of registrations) {
    if (reg.event !== event) continue;
    const cb = callbacks.get(reg.handlerId);
    if (cb === undefined) continue;
    if (cb.once) dropRegistration(id);
    cb.fn({ event, id, payload });
  }
}

function openStream() {
  const es = new EventSource(eventsUrl);
  stream = es;
  retryTimer = null;
  es.onopen = () => {
    retryAttempt = 0;
  };
  es.onmessage = (message) => {
    dispatch(message.data);
  };
  es.onerror = () => {
    if (stream !== es) return;
    stream = null;
    es.close();
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  if (retryTimer !== null) return;
  const base = Math.min(SSE_CAP_MS, SSE_BASE_MS * 2 ** retryAttempt);
  retryAttempt++;
  // Jitter downwards only, so the cap still bounds the wait.
  const delay = base * (0.75 + Math.random() * 0.25);
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (registrations.size > 0) openStream();
  }, delay);
}

function ensureStream() {
  if (stream !== null || retryTimer !== null) return;
  openStream();
}

function install() {
  if (window.__ROAT_WEB__ !== 1) return;
  if ("__TAURI_INTERNALS__" in window) return;

  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("token");
  if (fromUrl !== null) {
    sessionStorage.setItem(TOKEN_KEY, fromUrl);
    url.searchParams.delete("token");
    history.replaceState(history.state, "", url);
  }
  token = fromUrl ?? sessionStorage.getItem(TOKEN_KEY) ?? "";
  // EventSource cannot set headers, so the token rides on the query string.
  eventsUrl = token === "" ? "/events" : `/events?token=${encodeURIComponent(token)}`;

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (_event: string, eventId: number) => {
      dropRegistration(eventId);
    },
  };

  const internals: Internals = {
    invoke,
    transformCallback: (callback: Callback, once = false) => {
      nextCallbackId += 1;
      callbacks.set(nextCallbackId, { fn: callback, once });
      return nextCallbackId;
    },
    unregisterCallback: (id: number) => {
      callbacks.delete(id);
    },
    convertFileSrc: (path: string) => path,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
  window.__TAURI_INTERNALS__ = internals;
  console.info("[web] roat web transport installed");
}

install();

export {};
