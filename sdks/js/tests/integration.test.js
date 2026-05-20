import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ConfigPoller } from "../src/config.js";

function makeFakeFetch(handlers) {
  return async (url, init = {}) => {
    const handler = handlers.shift();
    if (!handler) throw new Error(`unexpected fetch ${url}`);
    return handler(url, init);
  };
}

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => headers[k.toLowerCase()] ?? null,
    },
    async json() { return body; },
    async arrayBuffer() { return new TextEncoder().encode(JSON.stringify(body)).buffer; },
  };
}

describe("ConfigPoller", () => {
  it("rejects bad api keys", () => {
    expect(() => new ConfigPoller({
      apiKey: "not-a-flagstone-key",
      onUpdate: () => {},
    })).toThrow();
  });

  it("fetches a ruleset with bearer auth", async () => {
    let captured;
    const fetchImpl = makeFakeFetch([
      (url, init) => {
        captured = { url, init };
        return jsonResponse(200, { etag: "e1", flags: [], segments: [] }, { etag: "\"e1\"" });
      },
    ]);
    let received;
    const p = new ConfigPoller({
      apiKey: "flg_sk_abc",
      baseUrl: "http://example.test",
      intervalMs: 1000,
      onUpdate: (rs) => { received = rs; },
      fetchImpl,
    });
    await p.fetchOnce();
    expect(captured.url).toBe("http://example.test/api/v1/sdk/v1/config");
    expect(captured.init.headers.Authorization).toBe("Bearer flg_sk_abc");
    expect(received).toBeDefined();
    expect(p.etag).toBe('"e1"');
  });

  it("treats 304 as no-op", async () => {
    let calls = 0;
    const fetchImpl = makeFakeFetch([
      () => jsonResponse(200, { etag: "e1", flags: [], segments: [] }, { etag: "\"e1\"" }),
      () => { calls++; return jsonResponse(304, null); },
    ]);
    let updateCount = 0;
    const p = new ConfigPoller({
      apiKey: "flg_ck_abc",
      baseUrl: "http://example.test",
      intervalMs: 1000,
      onUpdate: () => { updateCount++; },
      fetchImpl,
    });
    await p.fetchOnce();
    await p.fetchOnce();
    expect(updateCount).toBe(1);
    expect(calls).toBe(1);
  });

  it("logs and ignores non-2xx responses", async () => {
    const warns = [];
    const fetchImpl = makeFakeFetch([
      () => jsonResponse(500, { error: "boom" }),
    ]);
    const p = new ConfigPoller({
      apiKey: "flg_sk_abc",
      baseUrl: "http://example.test",
      intervalMs: 1000,
      onUpdate: () => {},
      fetchImpl,
      logger: { warn: (m) => warns.push(m) },
    });
    await p.fetchOnce();
    expect(warns.length).toBe(1);
    expect(p.ruleset).toBeNull();
  });
});
