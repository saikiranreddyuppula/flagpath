// Thin wrapper around the browser/Node `EventSource` that connects to
// /api/v1/sdk/v1/stream and surfaces `config_changed` events to the SDK.
//
// EventSource cannot set custom request headers, so we pass the SDK key as
// the `?apiKey=` query parameter — the backend stream handler accepts the
// key in either the Authorization header (server-side use) or the query
// string (browser).
//
// Reconnect policy: the browser will auto-reconnect on transient drops, but
// some failures (4xx, CORS, network) bubble out as `onerror` and require
// manual restart. We also restart on those, with exponential backoff
// 1s -> 2s -> 5s -> 10s capped at 10s. Backoff resets to 1s whenever a
// `ready` event arrives, which is the server's signal that the new
// connection is fully established.

const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10000];

function pickEventSource() {
  if (typeof globalThis !== "undefined" && typeof globalThis.EventSource === "function") {
    return globalThis.EventSource;
  }
  return null;
}

export class FlagstoneStream {
  constructor({ baseUrl, apiKey, onChange, onError, EventSourceImpl, logger } = {}) {
    if (!apiKey) throw new Error("apiKey required");
    this.baseUrl = (baseUrl ?? "http://localhost:8080").replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.onChange = onChange ?? (() => {});
    this.onError = onError ?? (() => {});
    this.logger = logger ?? console;
    this.EventSourceImpl = EventSourceImpl ?? pickEventSource();
    this.es = null;
    this.closed = false;
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
  }

  open() {
    if (this.closed) return;
    if (!this.EventSourceImpl) {
      // Streaming unavailable in this runtime; fall back silently. The
      // ConfigPoller keeps things working — there's no need to raise.
      this.logger.warn?.("flagstone: EventSource unavailable; streaming disabled");
      return;
    }
    const url = `${this.baseUrl}/api/v1/sdk/v1/stream?apiKey=${encodeURIComponent(this.apiKey)}`;
    let es;
    try {
      es = new this.EventSourceImpl(url);
    } catch (err) {
      this.onError(err);
      this._scheduleReconnect();
      return;
    }
    this.es = es;

    es.addEventListener("ready", () => {
      // Connection confirmed by the server — backoff resets.
      this.reconnectAttempt = 0;
    });

    es.addEventListener("config_changed", () => {
      try {
        this.onChange();
      } catch (err) {
        this.logger.warn?.(`flagstone: onChange handler threw: ${err}`);
      }
    });

    es.onerror = (err) => {
      // The browser will sometimes auto-reconnect on its own (readyState
      // CONNECTING). Only intervene when the connection is actually closed.
      this.onError(err);
      if (es.readyState === 2 /* CLOSED */) {
        this._teardown();
        this._scheduleReconnect();
      }
    };
  }

  _scheduleReconnect() {
    if (this.closed) return;
    const idx = Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1);
    const delay = RECONNECT_DELAYS_MS[idx];
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
    if (typeof this.reconnectTimer?.unref === "function") this.reconnectTimer.unref();
  }

  _teardown() {
    if (this.es) {
      try { this.es.close(); } catch (_) { /* ignore */ }
      this.es = null;
    }
  }

  close() {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._teardown();
  }
}
