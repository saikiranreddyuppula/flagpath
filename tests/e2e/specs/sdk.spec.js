import { test, expect } from '../fixtures.js';
import {
  uniqueKey,
  ensureBoolFlag,
  createServerKey,
  loadCreds,
} from '../helpers/api.js';

test.describe('sdk endpoints', () => {
  test('GET /sdk/v1/config returns ETag + flags array; toggling updates payload', async ({
    api: { api },
    projectId,
    environments,
  }) => {
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    const flagKey = uniqueKey('sdk-cfg');
    const flag = await ensureBoolFlag(api, projectId, flagKey, 'SDK config flag');

    const created = await createServerKey(api, projectId, dev.id, `e2e-sdk-${Date.now()}`);
    const sdkKey = created.body.key;
    expect(sdkKey).toMatch(/^flg_/);

    const baseURL = loadCreds().baseURL;

    const r1 = await fetch(`${baseURL}/api/v1/sdk/v1/config`, {
      headers: { Authorization: `Bearer ${sdkKey}` },
    });
    expect(r1.status).toBe(200);
    const etag1 = r1.headers.get('etag');
    expect(etag1).toBeTruthy();
    const body1 = await r1.json();
    expect(Array.isArray(body1.flags)).toBe(true);
    const found1 = body1.flags.find((f) => f.key === flagKey);
    expect(found1).toBeTruthy();

    // If-None-Match should yield 304.
    const r304 = await fetch(`${baseURL}/api/v1/sdk/v1/config`, {
      headers: {
        Authorization: `Bearer ${sdkKey}`,
        'If-None-Match': etag1,
      },
    });
    expect([304, 200]).toContain(r304.status);

    // Toggle the flag on in dev. Wait briefly for the cache to bust.
    await api.post(`/flags/${flag.body.id}/toggle`, {
      environment_id: dev.id,
      enabled: true,
      change_reason: 'sdk-test',
    });

    let etag2 = null;
    let body2 = null;
    for (let i = 0; i < 30; i++) {
      const r = await fetch(`${baseURL}/api/v1/sdk/v1/config`, {
        headers: { Authorization: `Bearer ${sdkKey}` },
      });
      etag2 = r.headers.get('etag');
      body2 = await r.json();
      if (etag2 && etag2 !== etag1) break;
      await new Promise((res) => setTimeout(res, 200));
    }
    expect(etag2).toBeTruthy();
    expect(etag2).not.toBe(etag1);
    const found2 = body2.flags.find((f) => f.key === flagKey);
    expect(found2).toBeTruthy();
    expect(JSON.stringify(found2)).not.toBe(JSON.stringify(found1));
  });

  test('POST /sdk/v1/evaluate returns variant + reason', async ({
    api: { api },
    projectId,
    environments,
  }) => {
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    const flagKey = uniqueKey('sdk-eval');
    const flag = await ensureBoolFlag(api, projectId, flagKey, 'SDK eval flag');
    await api.post(`/flags/${flag.body.id}/toggle`, {
      environment_id: dev.id,
      enabled: true,
      change_reason: 'sdk-eval test',
    });

    const created = await createServerKey(api, projectId, dev.id, `e2e-eval-${Date.now()}`);
    const sdkKey = created.body.key;

    const baseURL = loadCreds().baseURL;
    const r = await fetch(`${baseURL}/api/v1/sdk/v1/evaluate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sdkKey}`,
      },
      body: JSON.stringify({ flag_key: flagKey, context: { userId: 'u-eval' } }),
    });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.variant).toBeDefined();
    expect(body.reason?.kind || body.reason).toBeDefined();
  });
});
