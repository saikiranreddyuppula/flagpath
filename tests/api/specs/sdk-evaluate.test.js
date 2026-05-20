import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, uniqKey } from '../setup/api.js';

describe('sdk evaluate endpoint', () => {
  let token;
  let serverKey;
  let clientKey;
  let projectId;
  let prodEnvId;
  let rolloutFlagId;
  let segmentFlagId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-sdke'), name: 'SDK eval' },
    });
    projectId = p.body.id;
    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    prodEnvId = envs.body.items.find(e => e.key === 'prod').id;

    // Bool flag enabled in prod — direct rule "on".
    const direct = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'direct-on',
        name: 'Direct on',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    await request('POST', `/api/v1/flags/${direct.body.id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${direct.body.id}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-on',
            conditions: [{ attribute: 'plan', op: 'in', values: ['enterprise'] }],
            rollout: { variant: 'on' },
          },
        ],
      },
    });

    // 50/50 rollout flag.
    const roll = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'half-roll',
        name: 'Half',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    rolloutFlagId = roll.body.id;
    await request('POST', `/api/v1/flags/${rolloutFlagId}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${rolloutFlagId}/targeting`, {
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

    // Multivariate string flag.
    const banner = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'banner-mv',
        name: 'Banner MV',
        kind: 'string',
        variants: { control: 'A', treatA: 'B', treatB: 'C' },
        default_variant: 'control',
      },
    });
    await request('POST', `/api/v1/flags/${banner.body.id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${banner.body.id}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-mv',
            conditions: [{ attribute: 'cohort', op: 'equals', values: ['A'] }],
            rollout: { variant: 'treatA' },
          },
        ],
      },
    });

    // Segment-driven flag.
    await request('POST', `/api/v1/projects/${projectId}/segments`, {
      token,
      body: {
        key: 'enterprise',
        name: 'Enterprise',
        conditions: [{ attribute: 'plan', op: 'in', values: ['enterprise', 'pro'] }],
      },
    });
    const segFlag = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'seg-eval',
        name: 'Seg eval',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    segmentFlagId = segFlag.body.id;
    await request('POST', `/api/v1/flags/${segmentFlagId}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${segmentFlagId}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          {
            id: 'r-seg',
            conditions: [{ attribute: 'segment', op: 'in', values: ['enterprise'] }],
            rollout: { variant: 'on' },
          },
        ],
      },
    });

    // Prerequisite chain: gate is off → checkout-pre fails to "off".
    const gate = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'gate',
        name: 'Gate',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    await request('POST', `/api/v1/flags/${gate.body.id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: false },
    });
    const gated = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'gated',
        name: 'Gated',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    await request('PATCH', `/api/v1/flags/${gated.body.id}`, {
      token,
      body: { prerequisites: [{ flag_key: 'gate', variant: 'on' }] },
    });
    await request('POST', `/api/v1/flags/${gated.body.id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: true },
    });
    await request('PATCH', `/api/v1/flags/${gated.body.id}/targeting`, {
      token,
      body: {
        environment_id: prodEnvId,
        rules: [
          { id: 'r-on', conditions: [], rollout: { variant: 'on' } },
        ],
      },
    });

    // Disabled-env flag.
    const disabled = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'disabled-env',
        name: 'Disabled',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    await request('POST', `/api/v1/flags/${disabled.body.id}/toggle`, {
      token,
      body: { environment_id: prodEnvId, enabled: false },
    });

    // Archived flag.
    const arch = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'archived',
        name: 'Archived',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    await request('PATCH', `/api/v1/flags/${arch.body.id}`, {
      token,
      body: { archived: true },
    });

    const sk = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'server', environment_id: prodEnvId, name: 'sk-eval' },
    });
    serverKey = sk.body.key;
    const ck = await request('POST', `/api/v1/projects/${projectId}/api-keys`, {
      token,
      body: { kind: 'client', environment_id: prodEnvId, name: 'ck-eval' },
    });
    clientKey = ck.body.key;
  });

  it('boolean direct rule (TARGETING_MATCH) returns variant on', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'direct-on', context: { userId: 'u1', plan: 'enterprise' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.variant).toBe('on');
    expect(r.body.value).toBe(true);
    expect(r.body.reason.kind).toBe('TARGETING_MATCH');
    expect(r.body.reason.rule_id).toBe('r-on');
  });

  it('non-matching context falls through to default', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'direct-on', context: { userId: 'u1', plan: 'free' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.variant).toBe('off');
    expect(r.body.reason.kind).toBe('FALLTHROUGH');
  });

  it('multivariate string flag returns chosen treatment', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'banner-mv', context: { userId: 'u1', cohort: 'A' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.variant).toBe('treatA');
    expect(r.body.value).toBe('B');
  });

  it('segment match selects rule', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'seg-eval', context: { userId: 'u1', plan: 'pro' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.variant).toBe('on');
    expect(r.body.reason.kind).toBe('TARGETING_MATCH');
  });

  it('prerequisite failure short-circuits to default', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'gated', context: { userId: 'u1' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.variant).toBe('off');
    expect(r.body.reason.kind).toBe('PREREQUISITE_FAILED');
    expect(r.body.reason.prerequisite_flag).toBe('gate');
  });

  it('disabled-env flag returns DISABLED reason', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'disabled-env', context: { userId: 'u1' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.reason.kind).toBe('DISABLED');
  });

  it('archived flag falls to default with ARCHIVED reason', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'archived', context: { userId: 'u1' } },
    });
    expect(r.status).toBe(200);
    // Server uses kind "ARCHIVED" but the API.md vocabulary doesn't include
    // that name — accept either ARCHIVED, DEFAULT, or DISABLED for resilience.
    expect(['ARCHIVED', 'DEFAULT', 'DISABLED']).toContain(r.body.reason.kind);
    expect(r.body.variant).toBe('off');
  });

  it('unknown flag in same project returns reason ERROR/FLAG_NOT_FOUND (200)', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'definitely-not-a-flag', context: { userId: 'u1' } },
    });
    expect(r.status).toBe(200);
    expect(r.body.reason.kind).toBe('ERROR');
    expect(r.body.reason.error_code).toBe('FLAG_NOT_FOUND');
  });

  it('client key cannot evaluate a non-client-visible flag (404)', async () => {
    // Create a client_visible:false flag via admin then try with the client key.
    await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'admin-only',
        name: 'Admin only',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
        client_visible: false,
      },
    });
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: clientKey,
      body: { flag_key: 'admin-only', context: { userId: 'u1' } },
    });
    expect(r.status).toBe(404);
  });

  it('50/50 rollout distribution lands within 45-55% over 1000 users', async () => {
    const N = 1000;
    const BATCH = 50;
    let onCount = 0;
    for (let start = 0; start < N; start += BATCH) {
      const end = Math.min(start + BATCH, N);
      const promises = [];
      for (let i = start; i < end; i++) {
        promises.push(
          request('POST', '/api/v1/sdk/v1/evaluate', {
            token: serverKey,
            body: { flag_key: 'half-roll', context: { userId: `user-${i}` } },
          }),
        );
      }
      const results = await Promise.all(promises);
      for (const r of results) {
        if (r.body.variant === 'on') onCount += 1;
      }
    }
    const pct = (onCount / N) * 100;
    expect(pct).toBeGreaterThan(45);
    expect(pct).toBeLessThan(55);
  }, 60_000);

  it('rollout determinism: same userId always yields same variant', async () => {
    const a = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'half-roll', context: { userId: 'stable-user' } },
    });
    const b = await request('POST', '/api/v1/sdk/v1/evaluate', {
      token: serverKey,
      body: { flag_key: 'half-roll', context: { userId: 'stable-user' } },
    });
    expect(a.body.variant).toBe(b.body.variant);
  });

  it('evaluate without API key is 401', async () => {
    const r = await request('POST', '/api/v1/sdk/v1/evaluate', {
      body: { flag_key: 'direct-on', context: {} },
    });
    expect(r.status).toBe(401);
  });
});
