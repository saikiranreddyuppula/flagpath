import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('targeting rules', () => {
  let token;
  let projectId;
  let prodEnvId;
  let flagId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-target'), name: 'Targeting' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;
    const f = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'roll',
        name: 'Roll',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    flagId = f.body.id;
    await request('POST', `/api/v1/flags/${flagId}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
  });

  it('PATCH targeting with single-variant rollout rule', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r1',
            description: 'Acme employees',
            conditions: [
              { attribute: 'email', op: 'endsWith', values: ['@acme.com'] },
            ],
            rollout: { variant: 'on' },
          },
        ],
      },
    });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.state.rules)).toBe(true);
    expect(r.body.state.rules[0].id).toBe('r1');
  });

  it('PATCH targeting with weighted rollout (50/50) accepted', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-roll',
            conditions: [],
            rollout: { weights: { on: 50, off: 50 }, bucketBy: 'userId' },
          },
        ],
      },
    });
    expect(r.status).toBe(200);
  });

  it('weights sum != 100 is 422 invalid_rules', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-bad',
            conditions: [],
            rollout: { weights: { on: 60, off: 30 }, bucketBy: 'userId' },
          },
        ],
      },
    });
    expect(r.status).toBe(422);
    expect(errCode(r.body)).toBe('invalid_rules');
  });

  it('weight references unknown variant is 422', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-bad',
            conditions: [],
            rollout: { weights: { on: 50, ghost: 50 }, bucketBy: 'userId' },
          },
        ],
      },
    });
    expect(r.status).toBe(422);
    expect(errCode(r.body)).toBe('invalid_rules');
  });

  it('rollout.variant referencing unknown variant is 422', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          { id: 'r-x', conditions: [], rollout: { variant: 'ghost' } },
        ],
      },
    });
    expect(r.status).toBe(422);
    expect(errCode(r.body)).toBe('invalid_rules');
  });

  it('unknown condition op is 422', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-x',
            conditions: [{ attribute: 'plan', op: 'foozle', values: ['enterprise'] }],
            rollout: { variant: 'on' },
          },
        ],
      },
    });
    expect(r.status).toBe(422);
  });

  it('default_variant_override referencing unknown variant is rejected', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        default_variant_override: 'ghost',
        rules: [],
      },
    });
    // Spec says 409 conflict; backend returns 409 with code "conflict".
    expect([409, 422]).toContain(r.status);
  });

  it('PATCH targeting on env not in flag project is 404', async () => {
    const fp = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('foreign-tgt'), name: 'Foreign' },
    });
    const fenvs = await request('GET', `/api/v1/projects/${fp.body.id}/environments`, { token });
    const foreignEnv = fenvs.body.items[0].id;
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: { environment_id: foreignEnv, rules: [] },
    });
    expect(r.status).toBe(404);
  });

  it('valid rules with multiple ops are accepted (in, equals, gt)', async () => {
    const r = await request('PATCH', `/api/v1/flags/${flagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-multi',
            conditions: [
              { attribute: 'plan', op: 'in', values: ['enterprise', 'pro'] },
              { attribute: 'name', op: 'equals', values: ['Dana'] },
              { attribute: 'age', op: 'gt', values: [18] },
            ],
            rollout: { variant: 'on' },
          },
        ],
      },
    });
    expect(r.status).toBe(200);
  });
});
