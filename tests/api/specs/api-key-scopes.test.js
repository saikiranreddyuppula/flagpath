import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, uniqKey } from '../setup/api.js';

describe('api key scopes', () => {
  let token;
  let projectId;
  let prodEnvId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-scopes'), name: 'Scopes' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
  });

  it('POST /api-keys accepts scopes and round-trips them on GET/list', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: {
        kind: 'server',
        environment_id: prodEnvId,
        name: 'Scoped server key',
        scopes: ['sdk:read', 'flag:read'],
      },
    });
    expect(r.status).toBe(201);
    expect(r.body.scopes).toEqual(['sdk:read', 'flag:read']);
    const id = r.body.id;

    const got = await request('GET', `/api/v1/api-keys/${id}`, { token });
    expect(got.status).toBe(200);
    expect(got.body.scopes).toEqual(['sdk:read', 'flag:read']);

    const list = await request('GET', `/api/v1/projects/${projectId}/api-keys`, { token });
    expect(list.status).toBe(200);
    const found = list.body.items.find(k => k.id === id);
    expect(found).toBeTruthy();
    expect(found.scopes).toEqual(['sdk:read', 'flag:read']);
  });

  it('PATCH /api-keys/:id can change scopes and name', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: {
        kind: 'server',
        environment_id: prodEnvId,
        name: 'Patchable',
        scopes: ['sdk:read'],
      },
    });
    expect(r.status).toBe(201);
    const id = r.body.id;

    const patched = await request('PATCH', `/api/v1/api-keys/${id}`, {
      token,
      body: { name: 'Patchable-renamed', scopes: ['flag:read', 'flag:update'] },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.name).toBe('Patchable-renamed');
    expect(patched.body.scopes).toEqual(['flag:read', 'flag:update']);
  });

  it('SDK key with default scopes can still hit /sdk/v1/config', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'sdk', environment_id: prodEnvId, name: 'Default SDK' },
    });
    expect(r.status).toBe(201);
    expect(Array.isArray(r.body.scopes)).toBe(true);
    const sdkRes = await request('GET', '/api/v1/sdk/v1/config', { token: r.body.key });
    expect(sdkRes.status).toBe(200);
  });

  it('legacy keys without explicit scopes default to sdk:read', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: prodEnvId, name: 'No-scope' },
    });
    expect(r.status).toBe(201);
    expect(r.body.scopes).toEqual(['sdk:read']);
    // SDK config lookup still works (sdk:read covers /sdk/v1/*).
    const sdkRes = await request('GET', '/api/v1/sdk/v1/config', { token: r.body.key });
    expect(sdkRes.status).toBe(200);
  });
});
