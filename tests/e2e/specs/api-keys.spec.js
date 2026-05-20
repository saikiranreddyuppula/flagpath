import { test, expect } from '../fixtures.js';
import { createServerKey } from '../helpers/api.js';

test.describe('api keys', () => {
  test('create a server key via the API; returned plaintext is shown only once', async ({
    api: { api },
    projectId,
    environments,
  }) => {
    const env = environments[0];
    const created = await createServerKey(api, projectId, env.id, `e2e-server-${Date.now()}`);
    expect(created.body.key).toMatch(/^flg_/);
    expect(created.body.prefix).toMatch(/^flg_/);

    const list = await api.get(`/projects/${projectId}/api-keys`);
    const found = list.body.items.find((k) => k.id === created.body.id);
    expect(found).toBeTruthy();
    expect(found.key).toBeUndefined();
    expect(found.prefix).toBe(created.body.prefix);
  });

  test('rotate a key returns a new plaintext different from the original', async ({
    api: { api },
    projectId,
    environments,
  }) => {
    const env = environments[0];
    const created = await createServerKey(api, projectId, env.id, `e2e-rotate-${Date.now()}`);
    const original = created.body.key;
    const rotated = await api.post(`/api-keys/${created.body.id}/rotate`);
    expect(rotated.body.key).toMatch(/^flg_/);
    expect(rotated.body.key).not.toBe(original);
  });

  test('UI api-keys page renders shell + new key button', async ({ adminPage, projectKey }) => {
    await adminPage.goto(`/projects/${projectKey}/api-keys`);
    await expect(adminPage.getByRole('heading', { name: /api keys/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /new key/i }).first()).toBeVisible();
  });
});
