import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('flags CRUD', () => {
  let token;
  let projectId;
  let prodEnvId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-flag'), name: 'Flag CRUD' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
  });

  it('POST bool flag creates flag with states keyed by env', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'checkout-v2',
        name: 'Checkout v2',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toBe('checkout-v2');
    expect(r.body.states.dev).toBeTruthy();
    expect(r.body.states.staging).toBeTruthy();
    expect(r.body.states.prod).toBeTruthy();
    expect(r.body.states.prod.enabled).toBe(false);
  });

  it('POST multivariate string flag', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'banner',
        name: 'Banner',
        kind: 'string',
        variants: { control: 'Welcome', treatA: 'Hello', treatB: 'Howdy' },
        default_variant: 'control',
      },
    });
    expect(r.status).toBe(201);
    expect(Object.keys(r.body.variants).sort()).toEqual(['control', 'treatA', 'treatB']);
  });

  it('POST with single variant is 422 min_variants', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: uniqKey('one-variant'),
        name: 'Bad',
        kind: 'bool',
        variants: { only: true },
        default_variant: 'only',
      },
    });
    expect(r.status).toBe(422);
    expect(errCode(r.body)).toBe('min_variants');
  });

  it('POST with default_variant not in variants is 422', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: uniqKey('bad-default'),
        name: 'Bad',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'unknown',
      },
    });
    expect(r.status).toBe(422);
  });

  it('POST with duplicate key is 409 flag_key_taken', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'checkout-v2',
        name: 'Dup',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    expect(r.status).toBe(409);
    expect(errCode(r.body)).toBe('flag_key_taken');
  });

  it('GET /projects/:id/flags lists with states', async () => {
    const r = await request('GET', `/api/v1/projects/${projectId}/flags`, { token });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(2);
    const checkout = r.body.items.find(f => f.key === 'checkout-v2');
    expect(checkout.states).toBeTruthy();
    expect(checkout.states.prod).toBeTruthy();
  });

  it('GET /flags/:id returns full body with rules', async () => {
    const list = await request('GET', `/api/v1/projects/${projectId}/flags`, { token });
    const id = list.body.items.find(f => f.key === 'checkout-v2').id;
    const r = await request('GET', `/api/v1/flags/${id}`, { token });
    expect(r.status).toBe(200);
    expect(r.body.key).toBe('checkout-v2');
    expect(r.body.states.prod).toBeDefined();
    expect(Array.isArray(r.body.states.prod.rules)).toBe(true);
  });

  it('GET /flags/:id with bogus id is 404', async () => {
    const r = await request('GET', '/api/v1/flags/01HXFAKEFAKE', { token });
    expect(r.status).toBe(404);
  });

  it('PATCH updates name and description', async () => {
    const list = await request('GET', `/api/v1/projects/${projectId}/flags`, { token });
    const id = list.body.items.find(f => f.key === 'checkout-v2').id;
    const r = await request('PATCH', `/api/v1/flags/${id}`, {
      token,
      body: { name: 'Checkout v2 Updated', description: 'updated' },
    });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Checkout v2 Updated');
  });

  it('POST /flags/:id/toggle flips enabled in given env', async () => {
    const list = await request('GET', `/api/v1/projects/${projectId}/flags`, { token });
    const id = list.body.items.find(f => f.key === 'checkout-v2').id;
    const r = await request('POST', `/api/v1/flags/${id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    expect(r.status).toBe(200);
    expect(r.body.state.enabled).toBe(true);
  });

  it('POST toggle for env not in flag project is 404', async () => {
    const list = await request('GET', `/api/v1/projects/${projectId}/flags`, { token });
    const id = list.body.items.find(f => f.key === 'checkout-v2').id;
    // Spawn a foreign project to grab a foreign env.
    const fp = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('foreign'), name: 'Foreign' },
    });
    const fenvs = await request('GET', `/api/v1/projects/${fp.body.id}/environments`, { token });
    const foreignEnv = fenvs.body.items[0].id;
    const r = await request('POST', `/api/v1/flags/${id}/toggle`, {
      token,
      body: { environment_id: foreignEnv, enabled: true },
    });
    expect(r.status).toBe(404);
  });

  it('DELETE flag (soft archive) returns 204', async () => {
    const create = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: uniqKey('disposable'),
        name: 'Trash',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    const r = await request('DELETE', `/api/v1/flags/${create.body.id}`, { token });
    expect(r.status).toBe(204);
  });
});
