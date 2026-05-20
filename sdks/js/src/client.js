import { ConfigPoller } from "./config.js";
import { WasmEvaluator, readWasmFromPath } from "./eval.js";
import { FlagstoneStream } from "./stream.js";

const FLUSH_AT_EVENTS = 100;
const FLUSH_INTERVAL_MS = 30000;

// Stable, deep-sorted JSON serializer. Used as input to the context hash so
// `{a: 1, b: 2}` and `{b: 2, a: 1}` produce identical hashes.
function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map(stableStringify).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

// FNV-1a 32-bit fallback. Not cryptographic — only used when SubtleCrypto
// isn't available (older Node, restricted browser contexts). Emits 8-hex
// chars so the backend can still bucket on it.
function fnv1aHex(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8);
}

// Async because SubtleCrypto.digest is async. Resolves to a stable hex string
// for the given context. Returns "" for `null`/`undefined` so the backend can
// distinguish "no context" from "hash of empty object".
async function hashContext(context) {
  if (context === null || context === undefined) return "";
  const serialised = stableStringify(context);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof TextEncoder !== "undefined") {
    try {
      const data = new TextEncoder().encode(serialised);
      const buf = await subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      // fall through to FNV-1a
    }
  }
  return fnv1aHex(serialised);
}

// normalizeReason coerces whatever the WASM/HTTP layer returned into the
// canonical structured shape `{ kind, rule_id?, prerequisite_flag?,
// prerequisite_variant?, error_code? }`. Required because the result may
// arrive as either an object (current) or a colon-string (legacy WASM
// builds), and consumers always want the object shape.
function normalizeReason(r) {
  if (r && typeof r === "object") return r;
  if (typeof r !== "string" || r.length === 0) {
    return { kind: "ERROR", error_code: "UNKNOWN" };
  }
  const [head, tail] = r.includes(":") ? [r.slice(0, r.indexOf(":")), r.slice(r.indexOf(":") + 1)] : [r, ""];
  switch (head) {
    case "RULE_MATCH":
    case "TARGETING_MATCH":
      return tail ? { kind: "TARGETING_MATCH", rule_id: tail } : { kind: "TARGETING_MATCH" };
    case "DEFAULT":
    case "FALLTHROUGH":
      return { kind: "FALLTHROUGH" };
    case "PREREQUISITE_FAILED":
      return tail ? { kind: "PREREQUISITE_FAILED", prerequisite_flag: tail } : { kind: "PREREQUISITE_FAILED" };
    case "FLAG_NOT_FOUND":
      return { kind: "ERROR", error_code: "FLAG_NOT_FOUND" };
    case "ERROR":
      return tail ? { kind: "ERROR", error_code: tail } : { kind: "ERROR" };
    default:
      return { kind: head };
  }
}

export class Client {
  constructor(opts = {}) {
    if (!opts.apiKey) throw new Error("apiKey required");
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? "http://localhost:8080").replace(/\/+$/, "");
    this.pollIntervalSeconds = opts.pollIntervalSeconds ?? 30;
    this.logger = opts.logger ?? console;
    this.fetch = opts.fetch ?? globalThis.fetch?.bind(globalThis);
    this.wasmUrl = opts.wasmUrl ?? null;
    this.wasmPath = opts.wasmPath ?? null;
    this.wasmBytes = opts.wasmBytes ?? null;

    this.evaluator = new WasmEvaluator();
    this.poller = new ConfigPoller({
      apiKey: this.apiKey,
      baseUrl: this.baseUrl,
      intervalMs: this.pollIntervalSeconds * 1000,
      logger: this.logger,
      fetchImpl: this.fetch,
      onUpdate: (rs) => { this.ruleset = rs; },
    });
    this.ruleset = null;
    this.eventBuffer = [];
    this.flushTimer = null;
    this.started = false;
    this.stream = null;
  }

  async start(opts = {}) {
    if (this.started) return;
    await this._loadWasm();
    await this.poller.start();
    this._scheduleFlush();
    if (opts.stream) {
      this.stream = new FlagstoneStream({
        baseUrl: this.baseUrl,
        apiKey: this.apiKey,
        logger: this.logger,
        onChange: () => {
          this._refetchConfig().catch((err) =>
            this.logger.warn?.(`flagstone: stream refetch failed: ${err}`),
          );
        },
        onError: (err) => this.logger.warn?.(`flagstone: stream error: ${err}`),
      });
      this.stream.open();
    }
    this.started = true;
  }

  async _refetchConfig() {
    return this.poller.fetchOnce();
  }

  async _loadWasm() {
    if (this.wasmBytes) {
      await this.evaluator.loadFromBuffer(this.wasmBytes);
      return;
    }
    if (this.wasmUrl) {
      await this.evaluator.loadFromUrl(this.wasmUrl, this.fetch);
      return;
    }
    if (this.wasmPath) {
      const bytes = await readWasmFromPath(this.wasmPath);
      await this.evaluator.loadFromBuffer(bytes);
      return;
    }
    // Auto-resolve in node only.
    if (typeof process !== "undefined" && process.versions?.node) {
      const path = await import("node:path");
      const url = await import("node:url");
      const here = path.dirname(url.fileURLToPath(import.meta.url));
      const guess = path.resolve(here, "../../core-go/dist/core.wasm");
      try {
        const bytes = await readWasmFromPath(guess);
        await this.evaluator.loadFromBuffer(bytes);
        return;
      } catch (err) {
        throw new Error(
          `core.wasm not found at ${guess} - run \`make -C sdks/core-go wasm\` ` +
          `or pass {wasmPath} / {wasmUrl} to Client.`
        );
      }
    }
    throw new Error("wasmUrl or wasmBytes required in browser environments");
  }

  _scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setInterval(() => {
      this.flushEvents().catch((err) => this.logger.warn?.(`flagstone: flush err ${err}`));
    }, FLUSH_INTERVAL_MS);
    if (typeof this.flushTimer.unref === "function") this.flushTimer.unref();
  }

  async stop() {
    this.poller.stop();
    if (this.stream) {
      this.stream.close();
      this.stream = null;
    }
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = null;
    await this.flushEvents().catch(() => {});
    this.evaluator = null;
    this.started = false;
  }

  evaluate(flagKey, context) {
    if (!this.ruleset) {
      return { variant: "", value: null, reason: { kind: "ERROR", error_code: "NO_RULESET" } };
    }
    let result;
    try {
      result = this.evaluator.evaluate(this.ruleset, flagKey, context ?? {});
    } catch (err) {
      this.logger.warn?.(`flagstone: eval error: ${err}`);
      return { variant: "", value: null, reason: { kind: "ERROR", error_code: "EVAL_ERROR" } };
    }
    const reason = normalizeReason(result.reason);
    // Hashing the context is async (SubtleCrypto), but `evaluate` is sync —
    // and used inside hot paths. Buffer the event synchronously with a
    // pending hash; the flush path awaits it before serialising the batch.
    this._record(flagKey, result.variant, reason, context);
    return {
      variant: result.variant ?? "",
      value: result.value ?? null,
      reason,
    };
  }

  bool_variation(flagKey, context, defaultValue) {
    const r = this.evaluate(flagKey, context);
    if (r.reason.kind === "ERROR" || typeof r.value !== "boolean") return defaultValue;
    return r.value;
  }

  string_variation(flagKey, context, defaultValue) {
    const r = this.evaluate(flagKey, context);
    if (r.reason.kind === "ERROR" || typeof r.value !== "string") return defaultValue;
    return r.value;
  }

  number_variation(flagKey, context, defaultValue) {
    const r = this.evaluate(flagKey, context);
    if (r.reason.kind === "ERROR" || typeof r.value !== "number") return defaultValue;
    return r.value;
  }

  json_variation(flagKey, context, defaultValue) {
    const r = this.evaluate(flagKey, context);
    if (r.reason.kind === "ERROR" || r.value === null || r.value === undefined) return defaultValue;
    return r.value;
  }

  _record(flagKey, variant, reason, context) {
    // `contextHashPromise` is intentionally not awaited here. Each buffered
    // event holds the pending hash; `flushEvents` resolves them all in one
    // `Promise.all` before serialising. This keeps `.evaluate()` synchronous.
    const evt = {
      flag_key: flagKey,
      variant,
      ts: new Date().toISOString(),
      reason_kind: reason?.kind,
      rule_id: reason?.rule_id,
      _contextHashPromise: hashContext(context),
    };
    this.eventBuffer.push(evt);
    if (this.eventBuffer.length >= FLUSH_AT_EVENTS) {
      this.flushEvents().catch((err) => this.logger.warn?.(`flagstone: flush err ${err}`));
    }
  }

  async flushEvents() {
    if (this.eventBuffer.length === 0) return;
    if (!this.fetch) return;
    const batch = this.eventBuffer.splice(0, this.eventBuffer.length);
    // Resolve pending context hashes. Failures degrade to "" so the batch
    // still posts and the server-side variant counter still ticks.
    const hashes = await Promise.all(
      batch.map((e) => (e._contextHashPromise ?? Promise.resolve("")).catch(() => "")),
    );
    const wire = batch.map((e, i) => ({
      flag_key: e.flag_key,
      // Back-compat with previous field name; servers older than this rev
      // still accept it.
      flagKey: e.flag_key,
      variant: e.variant,
      ts: e.ts,
      reason_kind: e.reason_kind,
      rule_id: e.rule_id,
      context_hash: hashes[i] || "",
    }));
    try {
      const res = await this.fetch(`${this.baseUrl}/api/v1/sdk/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ events: wire }),
      });
      if (!res.ok) {
        this.logger.warn?.(`flagstone: events POST returned ${res.status}`);
      }
    } catch (err) {
      this.logger.warn?.(`flagstone: events POST failed: ${err}`);
      // best effort; drop the batch.
    }
  }
}
