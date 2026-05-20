// Polling client for /api/v1/sdk/v1/config. Honors ETag/304.

const DEFAULT_BASE = "http://localhost:8080";

export class ConfigPoller {
  constructor({ apiKey, baseUrl, intervalMs, logger, onUpdate, fetchImpl }) {
    if (!apiKey) throw new Error("apiKey required");
    if (!apiKey.startsWith("flg_ck_") && !apiKey.startsWith("flg_sk_") && !apiKey.startsWith("flg_dk_")) {
      throw new Error("apiKey must be a Flagstone key (flg_ck_, flg_sk_, or flg_dk_ prefix)");
    }
    this.apiKey = apiKey;
    this.baseUrl = (baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");
    this.intervalMs = intervalMs ?? 30000;
    this.logger = logger ?? console;
    this.onUpdate = onUpdate;
    this.fetch = fetchImpl ?? globalThis.fetch?.bind(globalThis);
    this.etag = null;
    this.ruleset = null;
    this.timer = null;
    this.stopped = false;
  }

  async fetchOnce() {
    if (!this.fetch) throw new Error("fetch not available; pass fetchImpl");
    const headers = { Authorization: `Bearer ${this.apiKey}` };
    if (this.etag) headers["If-None-Match"] = this.etag;
    const url = `${this.baseUrl}/api/v1/sdk/v1/config`;
    let res;
    try {
      res = await this.fetch(url, { headers });
    } catch (err) {
      this.logger.warn?.(`flagstone: config fetch failed: ${err}`);
      return false;
    }
    if (res.status === 304) return false;
    if (!res.ok) {
      this.logger.warn?.(`flagstone: config fetch returned ${res.status}`);
      return false;
    }
    const etagHeader = res.headers.get?.("etag");
    if (etagHeader) this.etag = etagHeader;
    const body = await res.json();
    this.ruleset = body;
    this.onUpdate?.(body);
    return true;
  }

  async start() {
    await this.fetchOnce();
    this.schedule();
  }

  schedule() {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      try {
        await this.fetchOnce();
      } catch (err) {
        this.logger.warn?.(`flagstone: poll error: ${err}`);
      }
      this.schedule();
    }, this.intervalMs);
    if (typeof this.timer.unref === "function") this.timer.unref();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
