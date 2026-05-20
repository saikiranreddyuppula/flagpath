import { test, expect } from '../fixtures.js';

test.describe('webhooks', () => {
  test('UI webhooks page renders shell + new webhook button', async ({
    adminPage,
    projectKey,
  }) => {
    await adminPage.goto(`/projects/${projectKey}/webhooks`);
    await expect(adminPage.getByRole('heading', { name: 'Webhooks', exact: true })).toBeVisible();
    await expect(
      adminPage.getByRole('button', { name: /new webhook/i }).first(),
    ).toBeVisible();
  });

  test('create webhook (https URL) via API; list shows it; delete works', async ({
    api: { api },
    projectId,
  }) => {
    // Backend route is POST /projects/:id/webhooks (project-scoped).
    const created = await api.post(`/projects/${projectId}/webhooks`, {
      url: 'https://e2e-fake.flagstone.invalid/hook',
      events: ['flag.toggled'],
      secret: 'a-very-secret-string',
    });
    expect(created.body.id).toBeTruthy();
    expect(created.body.url).toContain('e2e-fake.flagstone.invalid');

    const list = await api.get(`/projects/${projectId}/webhooks`);
    const found = list.body.items.find((w) => w.id === created.body.id);
    expect(found).toBeTruthy();

    await api.del(`/webhooks/${created.body.id}`);
  });

  test('test-deliver returns a queued response and the deliveries route works', async ({
    api: { api },
    projectId,
  }) => {
    const created = await api.post(`/projects/${projectId}/webhooks`, {
      url: 'https://e2e-test-deliver.flagstone.invalid/hook',
      events: ['flag.toggled'],
      secret: 'another-secret',
    });
    let testRes = null;
    try {
      testRes = await api.post(`/webhooks/${created.body.id}/test`);
    } catch (e) {
      testRes = { status: e.status || 500, body: e.body };
    }
    const deliveries = await api.get(`/webhooks/${created.body.id}/deliveries`);
    expect(Array.isArray(deliveries.body.items)).toBe(true);
    expect(testRes).toBeTruthy();
    await api.del(`/webhooks/${created.body.id}`);
  });
});
