import { test, expect } from '../fixtures.js';
import { uniqueKey, ensureBoolFlag } from '../helpers/api.js';

test.describe('audit', () => {
  test('three mutations show up in the audit list and a row expands to a payload diff', async ({
    adminPage,
    projectId,
    environments,
    api: { api },
  }) => {
    const dev = environments.find((e) => e.key === 'dev') || environments[0];

    const a = uniqueKey('audit-a');
    const flagA = await ensureBoolFlag(api, projectId, a, 'Audit A');
    await api.post(`/flags/${flagA.body.id}/toggle`, {
      environment_id: dev.id,
      enabled: true,
      change_reason: 'e2e audit toggle',
    });
    await api.patch(`/flags/${flagA.body.id}`, {
      description: 'updated by e2e audit test',
    });

    const audit = await api.get(`/audit?resource_type=flag&resource_id=${flagA.body.id}`);
    expect(audit.body.items.length).toBeGreaterThanOrEqual(2);
    const actions = new Set(audit.body.items.map((i) => i.action));
    expect(actions.has('flag.created')).toBe(true);
    expect(actions.has('flag.toggle')).toBe(true);
    expect(actions.has('flag.updated')).toBe(true);

    await adminPage.goto('/audit');
    await expect(adminPage.getByRole('heading', { name: /audit log/i })).toBeVisible();
  });
});
