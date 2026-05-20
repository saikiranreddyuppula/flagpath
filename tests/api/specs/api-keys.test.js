import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('api keys', () => {
  let token;
  let projectId;
  let prodEnvId;
  let serverKeyId;
  let serverKeyPlaintext;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-key'), name: 'Keys' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
  });

  it('POST creates a server key and returns plaintext exactly once', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: prodEnvId, name: 'Backend prod' },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toMatch(/^flg_sk_/);
    expect(r.body.kind).toBe('server');
    expect(r.body.prefix).toMatch(/^flg_sk_/);
    serverKeyId = r.body.id;
    serverKeyPlaintext = r.body.key;
  });

  it('POST client key returns flg_ck_ prefix', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'client', environment_id: prodEnvId, name: 'Browser prod' },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toMatch(/^flg_ck_/);
  });

  it('POST sdk key returns flg_dk_ prefix', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'sdk', environment_id: prodEnvId, name: 'Mobile' },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toMatch(/^flg_dk_/);
  });

  it('POST with invalid kind is 422', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'gibberish', environment_id: prodEnvId, name: 'Bad' },
    });
    expect(r.status).toBe(422);
  });

  it('POST with foreign environment is 404', async () => {
    // Make a different project, take its env id.
    const fp = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('foreign-keys'), name: 'Foreign' },
    });
    const fenvs = await request('GET', `/api/v1/projects/${fp.body.id}/environments`, { token });
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: fenvs.body.items[0].id, name: 'Bad' },
    });
    expect(r.status).toBe(404);
  });

  it('GET /api-keys lists keys without plaintext', async () => {
    const r = await request('GET', `/api/v1/projects/${projectId}/api-keys`, { token });
    expect(r.status).toBe(200);
    for (const k of r.body.items) {
      expect(k.key).toBeUndefined();
    }
  });

  it('the plaintext we got actually authenticates against /sdk/v1/config', async () => {
    const r = await request('GET', '/api/v1/sdk/v1/config', { token: serverKeyPlaintext });
    expect(r.status).toBe(200);
  });

  it('POST /api-keys/:id/rotate returns new plaintext and old stops working', async () => {
    const r = await request('POST', `/api/v1/api-keys/${serverKeyId}/rotate`, { token });
    expect(r.status).toBe(200);
    expect(r.body.key).toMatch(/^flg_sk_/);
    const fresh = r.body.key;
    expect(fresh).not.toBe(serverKeyPlaintext);
    const oldRes = await request('GET', '/api/v1/sdk/v1/config', { token: serverKeyPlaintext });
    expect(oldRes.status).toBe(401);
    const newRes = await request('GET', '/api/v1/sdk/v1/config', { token: fresh });
    expect(newRes.status).toBe(200);
    serverKeyPlaintext = fresh;
  });

  it('DELETE /api-keys/:id revokes the key', async () => {
    const r = await request('DELETE', `/api/v1/api-keys/${serverKeyId}`, { token });
    expect(r.status).toBe(204);
    const after = await request('GET', '/api/v1/sdk/v1/config', { token: serverKeyPlaintext });
    expect(after.status).toBe(401);
  });

  it('DELETE on bogus id is 404', async () => {
    const r = await request('DELETE', '/api/v1/api-keys/01HXFAKEFAKE', { token });
    expect(r.status).toBe(404);
  });
});
