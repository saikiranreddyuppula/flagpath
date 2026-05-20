import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('segments', () => {
  let token;
  let projectId;
  let segId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-seg'), name: 'Segments' },
    });
    projectId = p.body.id;
  });

  it('POST segment with conditions', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: {
        key: 'enterprise',
        name: 'Enterprise',
        description: 'Big customers',
        conditions: [
          { attribute: 'plan', op: 'in', values: ['enterprise', 'pro'] },
        ],
      },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toBe('enterprise');
    segId = r.body.id;
  });

  it('GET segments lists', async () => {
    const r = await request('GET', `/api/v1/projects/${projectId}/segments`, { token });
    expect(r.status).toBe(200);
    expect(r.body.items.find(s => s.id === segId)).toBeTruthy();
  });

  it('POST with duplicate key is 409', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: { key: 'enterprise', name: 'Dup', conditions: [] },
    });
    expect(r.status).toBe(409);
  });

  it('POST with invalid op is 422', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: {
        key: uniqKey('badop'),
        name: 'Bad',
        conditions: [
          { attribute: 'plan', op: 'foozle', values: ['x'] },
        ],
      },
    });
    expect(r.status).toBe(422);
  });

  it('POST with invalid slug key is 422', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: { key: 'BAD-Key', name: 'Bad', conditions: [] },
    });
    expect(r.status).toBe(422);
  });

  it('PATCH updates conditions', async () => {
    const r = await request('PATCH', `/api/v1/segments/${segId}`, {
      token,
      body: {
        conditions: [
          { attribute: 'plan', op: 'equals', values: ['enterprise'] },
        ],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body.conditions[0].op).toBe('equals');
  });

  it('DELETE returns 204 when not in use', async () => {
    const r = await request('DELETE', `/api/v1/segments/${segId}`, { token });
    expect(r.status).toBe(204);
  });

  it('DELETE with bogus id is 404', async () => {
    const r = await request('DELETE', '/api/v1/segments/01HXFAKEFAKE', { token });
    expect(r.status).toBe(404);
  });

  it('segment_in_use blocks deletion when a flag rule references it', async () => {
    // Create new segment, attach to a flag, attempt delete.
    const seg = await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: {
        key: 'in-use',
        name: 'In use',
        conditions: [{ attribute: 'plan', op: 'in', values: ['x'] }],
      },
    });
    const flag = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'seg-flag',
        name: 'Seg flag',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    const prod = envs.body.items.find(e => e.key === 'prod').id;
    await request('POST', `/api/v1/flags/${flag.body.id}/toggle`, {
      token,
      body: { environment_id: prod, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${flag.body.id}/targeting`, {
      token,
      body: {
        environment_id: prod,
        rules: [
          {
            id: 'r-seg',
            conditions: [{ attribute: 'segment', op: 'in', values: ['in-use'] }],
            rollout: { variant: 'on' },
          },
        ],
      },
    });
    const del = await request('DELETE', `/api/v1/segments/${seg.body.id}`, { token });
    expect(del.status).toBe(409);
    expect(errCode(del.body)).toBe('segment_in_use');
  });
});
