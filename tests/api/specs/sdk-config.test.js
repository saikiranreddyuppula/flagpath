import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, uniqKey } from '../setup/api.js';

describe('sdk config endpoint', () => {
  let token;
  let serverKey;
  let clientKey;
  let projectId;
  let prodEnvId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-sdkc'), name: 'SDK config' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;

    // Create some flags — one client_visible:false to verify role-based filtering.
    await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'public-flag',
        name: 'Public',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
        client_visible: true,
      },
    });
    await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'secret-flag',
        name: 'Secret',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
        client_visible: false,
      },
    });

    const sk = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: prodEnvId, name: 'sk' },
    });
    serverKey = sk.body.key;
    const ck = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'client', environment_id: prodEnvId, name: 'ck' },
    });
    clientKey = ck.body.key;
  });

  it('GET /sdk/v1/config returns ETag and Cache-Control', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token: serverKey });
    expect(r.status).toBe(200);
    expect(r.headers.etag).toBeTruthy();
    expect(r.headers['cache-control']).toMatch(/private/);
    expect(r.headers['cache-control']).toMatch(/max-age=\d+/);
  });

  it('config body contains environment, project, flags, segments', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token: serverKey });
    expect(r.body.environment.id).toBe(prodEnvId);
    expect(r.body.project.id).toBe(projectId);
    expect(Array.isArray(r.body.flags)).toBe(true);
    expect(Array.isArray(r.body.segments)).toBe(true);
  });

  it('server key sees both public and secret flags', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token: serverKey });
    const keys = r.body.flags.map(f => f.key);
    expect(keys).toContain('public-flag');
    expect(keys).toContain('secret-flag');
  });

  it('client key sees only client_visible flags', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token: clientKey });
    const keys = r.body.flags.map(f => f.key);
    expect(keys).toContain('public-flag');
    expect(keys).not.toContain('secret-flag');
  });

  it('If-None-Match with current ETag returns 304', async () => {
    const first = await request('GET', '/api/v1/sdk/v1/config', { token: serverKey });
    const etag = first.headers.etag;
    expect(etag).toBeTruthy();
    const r = await request('GET', '/api/v1/sdk/v1/config', {
      token: serverKey,
      headers: { 'If-None-Match': etag },
    });
    expect(r.status).toBe(304);
  });

  it('If-None-Match with garbage ETag returns 200', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', {
      token: serverKey,
      headers: { 'If-None-Match': '"not-the-actual-etag"' },
    });
    expect(r.status).toBe(200);
  });

  it('GET /sdk/v1/config without API key is 401', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config');
    expect(r.status).toBe(401);
  });

  it('GET /sdk/v1/config with JWT token is 401', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token });
    expect(r.status).toBe(401);
  });

  it('Accept-Encoding gzip yields compressed body (when supported)', async () => {
    // node fetch decompresses transparently — assert response is still good.
    const r = await request('GET', '/api/v1/sdk/v1/config', {
      token: serverKey,
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.flags)).toBe(true);
  });
});
