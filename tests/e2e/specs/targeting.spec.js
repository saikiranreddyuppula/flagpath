import { test, expect } from '../fixtures.js';
import { uniqueKey, ensureBoolFlag } from '../helpers/api.js';

test.describe('targeting', () => {
  test('country IN [US, CA] rule round-trips via API', async ({
    projectId,
    environments,
    api: { api },
  }) => {
    const key = uniqueKey('targeting');
    const flag = await ensureBoolFlag(api, projectId, key, 'Targeting flag');
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    await api.patch(`/flags/${flag.body.id}/targeting`, {
      environment_id: dev.id,
      default_variant_override: null,
      rules: [
        {
          id: 'r1',
          description: 'country US/CA',
          conditions: [{ attribute: 'country', op: 'in', values: ['US', 'CA'] }],
          rollout: { variant: 'on' },
        },
      ],
      change_reason: 'e2e: country rule',
    });
    const detail = await api.get(`/flags/${flag.body.id}`);
    const stateForEnv = detail.body.states[dev.key];
    expect(stateForEnv.rules?.length).toBeGreaterThan(0);
    const cond = stateForEnv.rules[0].conditions[0];
    expect(cond.attribute).toBe('country');
    expect(cond.values).toEqual(expect.arrayContaining(['US', 'CA']));
  });

  test('weighted 50/50 rollout round-trips via API', async ({
    projectId,
    environments,
    api: { api },
  }) => {
    const key = uniqueKey('weighted');
    const flag = await ensureBoolFlag(api, projectId, key, 'Weighted flag');
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    await api.patch(`/flags/${flag.body.id}/targeting`, {
      environment_id: dev.id,
      default_variant_override: null,
      rules: [
        {
          id: 'r-weighted',
          description: 'split 50/50',
          conditions: [{ attribute: 'country', op: 'in', values: ['US'] }],
          rollout: { weights: { on: 50, off: 50 }, bucketBy: 'userId' },
        },
      ],
    });
    const detail = await api.get(`/flags/${flag.body.id}`);
    const r = detail.body.states[dev.key].rules[0];
    expect(r.rollout.weights.on + r.rollout.weights.off).toBe(100);
  });

  test('audit log shows a flag entry after a targeting save', async ({
    adminPage,
    projectId,
    environments,
    api: { api },
  }) => {
    const key = uniqueKey('audit-trail');
    const flag = await ensureBoolFlag(api, projectId, key, 'Audit trail flag');
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    await api.patch(`/flags/${flag.body.id}/targeting`, {
      environment_id: dev.id,
      default_variant_override: null,
      rules: [
        {
          id: 'r-aud',
          description: '',
          conditions: [{ attribute: 'country', op: 'in', values: ['US'] }],
          rollout: { variant: 'on' },
        },
      ],
      change_reason: 'audit-test',
    });

    await adminPage.goto('/audit');
    await expect(adminPage.getByRole('heading', { name: /audit log/i })).toBeVisible();
    const audit = await api.get(`/audit?resource_type=flag&resource_id=${flag.body.id}`);
    expect(audit.body.items.length).toBeGreaterThan(0);
  });

  test('individual targeted user persists via API', async ({
    projectId,
    environments,
    api: { api },
  }) => {
    const key = uniqueKey('individual');
    const flag = await ensureBoolFlag(api, projectId, key, 'Individual targeting');
    const dev = environments.find((e) => e.key === 'dev') || environments[0];
    await api.patch(`/flags/${flag.body.id}/targeting`, {
      environment_id: dev.id,
      default_variant_override: null,
      rules: [
        {
          id: 'r-ind',
          description: 'individual',
          targetIndividual: true,
          conditions: [
            { attribute: 'userId', op: 'in', values: ['alice@flagstone.local'] },
          ],
          rollout: { variant: 'on' },
        },
      ],
    });
    const detail = await api.get(`/flags/${flag.body.id}`);
    const dump = JSON.stringify(detail.body.states[dev.key].rules);
    expect(dump).toContain('alice@flagstone.local');
  });
});
