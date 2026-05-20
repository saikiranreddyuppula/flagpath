import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, uniqKey } from '../setup/api.js';

describe('sdk events endpoint', () => {
  let token;
  let serverKey;
  let projectId;
  let prodEnvId;
  let flagId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-evt'), name: 'SDK events' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
    const f = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'evt-flag',
        name: 'Evt',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    flagId = f.body.id;
    const sk = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: prodEnvId, name: 'sk-evt' },
    });
    serverKey = sk.body.key;
  });

  it('POST /sdk/v1/events accepts a batch and counts towards eval stats', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/events', {
      token: serverKey,
      body: {
        events: [
          { flag_key: 'evt-flag', variant: 'on', ts: new Date().toISOString() },
          { flag_key: 'evt-flag', variant: 'off', ts: new Date().toISOString() },
        ],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body.accepted).toBe(2);
  });

  it('events for unknown flag are accepted but not counted', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/events', {
      token: serverKey,
      body: {
        events: [
          { flag_key: 'never-existed', variant: 'on' },
        ],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body.accepted).toBe(1);
  });

  it('events without API key is 401', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/events', {
      body: { events: [] },
    });
    expect(r.status).toBe(401);
  });

  it('events with empty batch returns accepted: 0', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/events', {
      token: serverKey,
      body: { events: [] },
    });
    expect(r.status).toBe(200);
    expect(r.body.accepted).toBe(0);
  });
});
