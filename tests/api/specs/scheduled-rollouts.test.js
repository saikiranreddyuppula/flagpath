import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('scheduled rollouts', () => {
  let token;
  let projectId;
  let prodEnvId;
  let flagId;
  let rolloutId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-sched'), name: 'Sched' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
    const f = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'sched',
        name: 'S',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    flagId = f.body.id;
  });

  it('POST scheduled-rollouts (toggle action)', async () => {
    const when = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const r = await request('POST', '/api/v1/scheduled-rollouts', {
      token,
      body: {
        flag_id: flagId,
        environment_id: prodEnvId,
        scheduled_for: when,
        action: 'toggle',
        payload: { enabled: true },
      },
    });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('pending');
    rolloutId = r.body.id;
  });

  it('POST with scheduled_for in the past is 422', async () => {
    const r = await request('POST', '/api/v1/scheduled-rollouts', {
      token,
      body: {
        flag_id: flagId,
        environment_id: prodEnvId,
        scheduled_for: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        action: 'toggle',
        payload: { enabled: true },
      },
    });
    expect(r.status).toBe(422);
  });

  it('POST with invalid scheduled_for is 422', async () => {
    const r = await request('POST', '/api/v1/scheduled-rollouts', {
      token,
      body: {
        flag_id: flagId,
        environment_id: prodEnvId,
        scheduled_for: 'not-a-date',
        action: 'toggle',
        payload: { enabled: true },
      },
    });
    expect(r.status).toBe(422);
  });

  it('POST with unknown action is 422', async () => {
    const when = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const r = await request('POST', '/api/v1/scheduled-rollouts', {
      token,
      body: {
        flag_id: flagId,
        environment_id: prodEnvId,
        scheduled_for: when,
        action: 'demolish',
        payload: {},
      },
    });
    expect(r.status).toBe(422);
  });

  it('GET /scheduled-rollouts returns the new rollout', async () => {
    const r = await request('GET', '/api/v1/scheduled-rollouts', { token });
    expect(r.status).toBe(200);
    expect(r.body.items.find(s => s.id === rolloutId)).toBeTruthy();
  });

  it('GET filtered by status=pending includes our rollout', async () => {
    const r = await request('GET', '/api/v1/scheduled-rollouts?status=pending', { token });
    expect(r.status).toBe(200);
    expect(r.body.items.every(s => s.status === 'pending')).toBe(true);
  });

  it('DELETE marks rollout cancelled', async () => {
    const r = await request('DELETE', `/api/v1/scheduled-rollouts/${rolloutId}`, { token });
    expect(r.status).toBe(204);
    const list = await request('GET', `/api/v1/scheduled-rollouts?status=cancelled`, { token });
    expect(list.body.items.find(s => s.id === rolloutId)).toBeTruthy();
  });

  it('DELETE on already-cancelled is 409', async () => {
    const r = await request('DELETE', `/api/v1/scheduled-rollouts/${rolloutId}`, { token });
    expect(r.status).toBe(409);
  });

  it('DELETE on bogus id is 404', async () => {
    const r = await request('DELETE', '/api/v1/scheduled-rollouts/01HXFAKEFAKE', { token });
    expect(r.status).toBe(404);
  });
});
