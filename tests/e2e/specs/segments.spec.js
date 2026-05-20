import { test, expect } from '../fixtures.js';
import {
  uniqueKey,
  ensureBoolFlag,
  createSegment,
  createServerKey,
  loadCreds,
} from '../helpers/api.js';

test.describe('segments', () => {
  test('segment with 2 conditions is reachable via the UI route', async ({
    adminPage,
    projectKey,
    projectId,
    api: { api },
  }) => {
    const key = uniqueKey('beta');
    await createSegment(api, projectId, key, 'Beta testers', [
      { attribute: 'country', op: 'in', values: ['US'] },
      { attribute: 'plan', op: 'in', values: ['pro'] },
    ]);

    await adminPage.goto(`/projects/${projectKey}/segments`);
    await expect(
      adminPage.getByRole('heading', { name: /segments/i }).first(),
    ).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /new segment/i }).first()).toBeVisible();
  });

  test('reference a segment from a flag rule and verify SDK eval matches', async ({
    api: { api },
    projectId,
    environments,
  }) => {
    const segKey = uniqueKey('vips');
    const flagKey = uniqueKey('seg-ref');
    const dev = environments.find((e) => e.key === 'dev') || environments[0];

    await createSegment(api, projectId, segKey, 'VIP segment', [
      { attribute: 'plan', op: 'in', values: ['vip'] },
    ]);

    const flag = await ensureBoolFlag(api, projectId, flagKey, 'Segment-ref flag');
    await api.post(`/flags/${flag.body.id}/toggle`, {
      environment_id: dev.id,
      enabled: true,
      change_reason: 'e2e seg test',
    });
    await api.patch(`/flags/${flag.body.id}/targeting`, {
      environment_id: dev.id,
      default_variant_override: null,
      rules: [
        {
          id: 'r-seg',
          description: 'segment vips',
          // Per CONTEXT.md S-SEG-3: { attribute:"segment", op:"in", values:[<seg_key>] }
          // (the UI's "inSegment" op is not accepted by the backend validator).
          conditions: [{ attribute: 'segment', op: 'in', values: [segKey] }],
          rollout: { variant: 'on' },
        },
      ],
      change_reason: 'e2e segment ref',
    });

    const apiKey = await createServerKey(api, projectId, dev.id, `e2e-seg-${Date.now()}`);
    const sdkKey = apiKey.body.key;

    const baseURL = loadCreds().baseURL;
    async function eval_(context) {
      const r = await fetch(`${baseURL}/api/v1/sdk/v1/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sdkKey}`,
        },
        body: JSON.stringify({ flag_key: flagKey, context }),
      });
      return { status: r.status, body: await r.json() };
    }

    const matched = await eval_({ userId: 'u1', plan: 'vip' });
    expect(matched.status).toBe(200);
    expect(matched.body.variant).toBe('on');

    const fallthrough = await eval_({ userId: 'u2', plan: 'free' });
    expect(fallthrough.status).toBe(200);
    expect(fallthrough.body.variant).not.toBe('on');
  });
});
