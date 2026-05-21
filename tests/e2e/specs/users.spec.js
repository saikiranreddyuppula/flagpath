import { test, expect } from '../fixtures.js';

test.describe('users', () => {
  test('invite a member, password is shown once, then they are forbidden from /settings/users', async ({
    page,
    creds,
  }) => {
    // Log in as admin.
    await page.goto('/login');
    await page.getByLabel('Email').fill(creds.adminEmail);
    await page.getByLabel('Password').fill(creds.adminPassword);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    await page.goto('/settings/users');
    await page.getByRole('button', { name: /invite( user)?/i }).first().click();

    const dialog = page.getByRole('dialog', { name: /invite user/i });
    const email = `e2e-invite-${Date.now()}@flagpath.local`;
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByRole('button', { name: /^invite$/i }).click();

    const reveal = page.getByRole('dialog').filter({ hasText: /initial password/i });
    await expect(reveal.first()).toBeVisible({ timeout: 5_000 });
    const initialPassword = (await reveal.locator('code').first().textContent())?.trim();
    expect(initialPassword?.length).toBeGreaterThan(8);
    await reveal
      .getByRole('button', { name: /i've shared it|dismiss|close/i })
      .first()
      .click();

    // Sign out as admin.
    const userButton = page
      .locator('aside')
      .locator('button')
      .filter({ hasText: /admin/i })
      .last();
    await userButton.click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await page.waitForURL(/\/login$/);

    // Sign in as the new member; they'll be force-redirected to change password.
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(initialPassword);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/profile/);

    // Change password to satisfy the must_change_password gate.
    const newMemberPassword = 'NewMemberPwd1!';
    await page.getByLabel('Current password').fill(initialPassword);
    await page.getByLabel('New password', { exact: true }).fill(newMemberPassword);
    await page.getByLabel('Confirm new password').fill(newMemberPassword);
    await page.getByRole('button', { name: /update password/i }).click();
    await page.waitForURL((url) => url.pathname !== '/profile', { timeout: 10_000 });
    // Some builds keep the member logged in after the forced-password flow;
    // others invalidate the JWT and send them back to /login. Support both.
    if (new URL(page.url()).pathname === '/login') {
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(newMemberPassword);
      await page.getByRole('button', { name: /sign in/i }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    }

    // Now hit /settings/users — members should see a "Forbidden" card per the
    // implementation in UsersList.jsx.
    await page.goto('/settings/users');
    await expect(page.getByRole('heading', { name: /forbidden/i })).toBeVisible();
  });
});
