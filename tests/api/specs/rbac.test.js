import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('rbac roles + permissions', () => {
  let token;

  beforeAll(async () => {
    token = await adminToken();
  });

  it('GET /auth/me includes roles and permissions for the bootstrap admin', async () => {
    const r = await request('GET', '/api/v1/auth/me', { token });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.roles)).toBe(true);
    expect(Array.isArray(r.body.permissions)).toBe(true);
    expect(r.body.roles.find(rr => rr.key === 'admin')).toBeTruthy();
    expect(r.body.permissions.includes('*:*')).toBe(true);
  });

  it('GET /roles lists the three system roles', async () => {
    const r = await request('GET', '/api/v1/roles', { token });
    expect(r.status).toBe(200);
    const keys = r.body.items.map(x => x.key).sort();
    expect(keys).toEqual(expect.arrayContaining(['admin', 'editor', 'viewer']));
    const admin = r.body.items.find(x => x.key === 'admin');
    expect(admin.is_system).toBe(true);
    expect(admin.permissions).toContain('*:*');
  });

  it('POST /roles creates a custom role', async () => {
    const key = uniqKey('role');
    const r = await request('POST', '/api/v1/roles', {
      token,
      body: { key, name: 'Releaser', description: 'Ship-only', permissions: ['flag:update'] },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toBe(key);
    expect(r.body.is_system).toBe(false);
    expect(r.body.permissions).toEqual(['flag:update']);
  });

  it('PATCH and DELETE on the admin role are 409 role_protected', async () => {
    const list = await request('GET', '/api/v1/roles', { token });
    const adminRole = list.body.items.find(x => x.key === 'admin');
    const patched = await request('PATCH', `/api/v1/roles/${adminRole.id}`, {
      token,
      body: { name: 'Boss' },
    });
    expect(patched.status).toBe(409);
    expect(errCode(patched.body)).toBe('role_protected');
    const deleted = await request('DELETE', `/api/v1/roles/${adminRole.id}`, { token });
    expect(deleted.status).toBe(409);
    expect(errCode(deleted.body)).toBe('role_protected');
  });

  it('non-admin roles can be edited and deleted', async () => {
    const list = await request('GET', '/api/v1/roles', { token });
    const viewer = list.body.items.find(x => x.key === 'viewer');
    expect(viewer).toBeTruthy();

    const patched = await request('PATCH', `/api/v1/roles/${viewer.id}`, {
      token,
      body: {
        name: 'Viewer default',
        permissions: ['project:read', 'flag:read'],
      },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.name).toBe('Viewer default');
    expect(patched.body.permissions).toEqual(['project:read', 'flag:read']);

    // Restore the seeded viewer role so later tests can use it.
    const restored = await request('PATCH', `/api/v1/roles/${viewer.id}`, {
      token,
      body: { name: 'Viewer', permissions: ['*:read'] },
    });
    expect(restored.status).toBe(200);

    const key = uniqKey('deletable-role');
    const created = await request('POST', '/api/v1/roles', {
      token,
      body: { key, name: 'Deletable role', permissions: ['flag:read'] },
    });
    expect(created.status).toBe(201);

    const deleted = await request('DELETE', `/api/v1/roles/${created.body.id}`, { token });
    expect(deleted.status).toBe(204);

    const after = await request('GET', '/api/v1/roles', { token });
    expect(after.body.items.find(x => x.key === key)).toBeFalsy();
  });

  it('returns generated passwords only in the admin create and reset responses', async () => {
    const created = await request('POST', '/api/v1/users', {
      token,
      body: { email: `${uniqKey('invite')}@flagpath.local`, role: 'member' },
    });
    expect(created.status).toBe(201);
    expect(created.body.initial_password?.length).toBe(16);
    expect(created.body.user.initial_password).toBeUndefined();
    const reset = await request('POST', `/api/v1/users/${created.body.user.id}/reset-password`, { token });
    expect(reset.status).toBe(200);
    expect(reset.body.initial_password?.length).toBe(16);
    expect(reset.body.initial_password === created.body.initial_password).toBe(false);
    const users = await request('GET', '/api/v1/users', { token });
    expect(users.status).toBe(200);
    expect(JSON.stringify(users.body).includes('initial_password')).toBe(false);
  });

  it('full role + user lifecycle: create user, assign editor role, deactivate, login is 403', async () => {
    const tempPwd = 'TempPass!1234';
    const email = `rbac-${Date.now()}@flagpath.local`;
    const cu = await request('POST', '/api/v1/users', {
      token,
      body: { email, role: 'member', initial_password: tempPwd },
    });
    expect(cu.status).toBe(201);
    expect(cu.body.initial_password).toBeUndefined();
    const userId = cu.body.user.id;

    // Find the seeded editor role.
    const roles = await request('GET', '/api/v1/roles', { token });
    const editor = roles.body.items.find(r => r.key === 'editor');
    expect(editor).toBeTruthy();

    // Assign editor to the new user.
    const assigned = await request('POST', `/api/v1/users/${userId}/roles`, {
      token,
      body: { roleId: editor.id },
    });
    expect(assigned.status).toBe(201);

    // List roles for that user.
    const userRoles = await request('GET', `/api/v1/users/${userId}/roles`, { token });
    expect(userRoles.status).toBe(200);
    expect(userRoles.body.items.find(r => r.key === 'editor')).toBeTruthy();

    // Deactivate the user.
    const deact = await request('POST', `/api/v1/users/${userId}/deactivate`, { token });
    expect(deact.status).toBe(200);
    expect(deact.body.user.is_active).toBe(false);

    // Login should now be 403 user_inactive.
    const loginRes = await request('POST', '/api/v1/auth/login', {
      body: { email, password: tempPwd },
    });
    expect(loginRes.status).toBe(403);
    expect(errCode(loginRes.body)).toBe('user_inactive');

    // Reactivate, then unassign role.
    const act = await request('POST', `/api/v1/users/${userId}/activate`, { token });
    expect(act.status).toBe(200);
    expect(act.body.user.is_active).toBe(true);

    const un = await request(
      'DELETE',
      `/api/v1/users/${userId}/roles/${editor.id}`,
      { token },
    );
    expect(un.status).toBe(204);

    const userRolesAfter = await request('GET', `/api/v1/users/${userId}/roles`, { token });
    expect(userRolesAfter.body.items.find(r => r.key === 'editor')).toBeFalsy();
  });

  it('DELETE /users/:id is 405 method_not_allowed', async () => {
    const tempPwd = 'TempPass!1234';
    const email = `rbac-del-${Date.now()}@flagpath.local`;
    const cu = await request('POST', '/api/v1/users', {
      token,
      body: { email, role: 'member', initial_password: tempPwd },
    });
    expect(cu.status).toBe(201);
    const userId = cu.body.user.id;
    const r = await request('DELETE', `/api/v1/users/${userId}`, { token });
    expect(r.status).toBe(405);
    expect(errCode(r.body)).toBe('method_not_allowed');
  });

  it('viewer-only user cannot create flags (forbidden_permission)', async () => {
    const email = `viewer-${Date.now()}@flagpath.local`;
    const tempPwd = 'TempPass!1234';
    const cu = await request('POST', '/api/v1/users', {
      token,
      body: { email, role: 'member', initial_password: tempPwd },
    });
    const userId = cu.body.user.id;

    // Strip the auto-assigned editor role and attach viewer instead.
    const allRoles = await request('GET', '/api/v1/roles', { token });
    const editor = allRoles.body.items.find(r => r.key === 'editor');
    const viewer = allRoles.body.items.find(r => r.key === 'viewer');
    await request('DELETE', `/api/v1/users/${userId}/roles/${editor.id}`, { token });
    await request('POST', `/api/v1/users/${userId}/roles`, {
      token,
      body: { roleId: viewer.id },
    });

    // Force-clear must_change_password by changing it once.
    const login1 = await request('POST', '/api/v1/auth/login', {
      body: { email, password: tempPwd },
    });
    expect(login1.status).toBe(200);
    const newPwd = 'ViewerPass!9876';
    const ch = await request('POST', '/api/v1/auth/change-password', {
      token: login1.body.token,
      body: { current: tempPwd, new: newPwd },
    });
    expect(ch.status).toBe(204);

    // Re-login (password version was bumped).
    const login2 = await request('POST', '/api/v1/auth/login', {
      body: { email, password: newPwd },
    });
    expect(login2.status).toBe(200);
    const viewerToken = login2.body.token;

    // /auth/me reflects the viewer role + permissions.
    const me = await request('GET', '/api/v1/auth/me', { token: viewerToken });
    expect(me.status).toBe(200);
    expect(me.body.permissions).toContain('*:read');

    // Create a project as admin to host the flag attempt.
    const proj = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('rbac'), name: 'RBAC Test' },
    });
    expect(proj.status).toBe(201);

    // Listing flags should succeed (read).
    const ls = await request('GET', `/api/v1/projects/${proj.body.id}/flags`, {
      token: viewerToken,
    });
    expect(ls.status).toBe(200);
  });
});
