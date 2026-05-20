import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode } from '../setup/api.js';

describe('auth', () => {
  let token;
  beforeAll(async () => {
    token = await adminToken();
  });

  it('healthcheck returns 200', async () => {
    const r = await request('GET', '/api/v1/_health');
    expect(r.status).toBe(200);
  });

  it('login returns token + user payload', async () => {
    const r = await request('POST', '/api/v1/auth/login', {
      body: { email: 'admin@flagstone.local', password: process.env.BOOTSTRAP_PASSWORD },
    });
    expect(r.status).toBe(200);
    expect(typeof r.body.token).toBe('string');
    expect(r.body.token.length).toBeGreaterThan(20);
    expect(r.body.user.email).toBe('admin@flagstone.local');
    expect(r.body.user.role).toBe('admin');
    // The bootstrap admin's must_change_password is cleared by globalSetup
    // (it rotates the password to unlock the JWT middleware gate). The
    // assertion just enforces the field is present and is a boolean.
    expect(typeof r.body.user.must_change_password).toBe('boolean');
  });

  it('login with wrong password is 401 invalid_credentials', async () => {
    const r = await request('POST', '/api/v1/auth/login', {
      body: { email: 'admin@flagstone.local', password: 'definitely-not-it' },
    });
    expect(r.status).toBe(401);
    expect(errCode(r.body)).toBe('invalid_credentials');
  });

  it('login with unknown user is 401 invalid_credentials', async () => {
    const r = await request('POST', '/api/v1/auth/login', {
      body: { email: 'nobody@nowhere.test', password: 'whatever' },
    });
    expect(r.status).toBe(401);
    expect(errCode(r.body)).toBe('invalid_credentials');
  });

  it('GET /auth/me returns current user', async () => {
    const r = await request('GET', '/api/v1/auth/me', { token });
    expect(r.status).toBe(200);
    expect(r.body.email).toBe('admin@flagstone.local');
    expect(r.body.role).toBe('admin');
  });

  it('GET /auth/me without token is 401', async () => {
    const r = await request('GET', '/api/v1/auth/me');
    expect(r.status).toBe(401);
  });

  it('GET /auth/me with garbage token is 401', async () => {
    const r = await request('GET', '/api/v1/auth/me', { token: 'totally-not-a-jwt' });
    expect(r.status).toBe(401);
  });

  it('PATCH /auth/me updates name and theme', async () => {
    const r = await request('PATCH', '/api/v1/auth/me', {
      token,
      body: { name: 'Admin Person', theme: 'dark' },
    });
    expect(r.status).toBe(200);
    expect(r.body.user.name).toBe('Admin Person');
    expect(r.body.user.theme).toBe('dark');
  });

  it('PATCH /auth/me rejects invalid theme', async () => {
    const r = await request('PATCH', '/api/v1/auth/me', {
      token,
      body: { theme: 'plaid' },
    });
    expect(r.status).toBe(422);
    expect(errCode(r.body)).toBe('validation_failed');
  });
});
