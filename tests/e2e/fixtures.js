import { test as base, expect } from '@playwright/test';
import { loadCreds, makeAdminApi } from './helpers/api.js';

/**
 * Fixtures:
 *  - creds: bootstrap/admin info written by global-setup.
 *  - api: an authenticated admin axios-style API client (server-side).
 *  - adminPage: a Playwright page already logged in as admin and on the
 *    flags list of the seeded project.
 *  - projectKey, environments: convenience accessors.
 */
export const test = base.extend({
  creds: [
    async ({}, use) => {
      await use(loadCreds());
    },
    { scope: 'test' },
  ],
  api: [
    async ({}, use) => {
      const { token, api } = await makeAdminApi();
      await use({ token, api });
    },
    { scope: 'test' },
  ],
  projectKey: [
    async ({ creds }, use) => {
      await use(creds.project.key);
    },
    { scope: 'test' },
  ],
  projectId: [
    async ({ creds }, use) => {
      await use(creds.project.id);
    },
    { scope: 'test' },
  ],
  environments: [
    async ({ creds }, use) => {
      await use(creds.environments);
    },
    { scope: 'test' },
  ],
  adminPage: [
    async ({ page, creds }, use) => {
      // Log in via the UI: the SPA persists the JWT in localStorage via Zustand.
      await page.goto('/login');
      await page.getByLabel('Email').fill(creds.adminEmail);
      await page.getByLabel('Password').fill(creds.adminPassword);
      await Promise.all([
        page.waitForURL((url) => !url.pathname.startsWith('/login')),
        page.getByRole('button', { name: /sign in/i }).click(),
      ]);
      await page.goto(`/projects/${creds.project.key}/flags`);
      // The SPA shell (sidebar + heading) renders even when the project list
      // call fails — wait for the heading rather than the table contents.
      // `exact: true` so the empty-state's `<h2>No flags yet</h2>` (which
      // also accessible-names as "...flags...") doesn't trigger a strict-
      // mode violation alongside the page-title `<h1>Flags</h1>`.
      await expect(page.getByRole('heading', { name: 'Flags', exact: true })).toBeVisible({
        timeout: 10_000,
      });
      await use(page);
    },
    { scope: 'test' },
  ],
});

export { expect };
