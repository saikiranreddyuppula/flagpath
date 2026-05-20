import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('environments', () => {
  let token;
  let projectId;

  beforeAll(async () => {
    token = await adminToken();
    const r = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-env'), name: 'Env tests' },
    });
    projectId = r.body.id;
  });

  it('GET project envs lists three default envs', async () => {
    const r = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(3);
  });

  it('POST creates a new env with defaults', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      token,
      body: { key: 'qa', name: 'QA' },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toBe('qa');
    expect(r.body.name).toBe('QA');
    expect(r.body.color).toBe('#94a3b8');
    expect(r.body.require_approval).toBe(false);
  });

  it('POST with duplicate key is 409', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      token,
      body: { key: 'qa', name: 'Dup' },
    });
    expect(r.status).toBe(409);
  });

  it('PATCH updates color and require_approval', async () => {
    const list = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    const qa = list.body.items.find(e => e.key === 'qa');
    const r = await request('PATCH', `/api/v1/environments/${qa.id}`, {
      token,
      body: { color: '#3b82f6', require_approval: true },
    });
    expect(r.status).toBe(200);
    expect(r.body.color).toBe('#3b82f6');
    expect(r.body.require_approval).toBe(true);
  });

  it('PATCH on missing env is 404', async () => {
    const r = await request('PATCH', '/api/v1/environments/01HXFAKEFAKE', {
      token,
      body: { name: 'x' },
    });
    expect(r.status).toBe(404);
  });

  it('DELETE env removes it', async () => {
    const create = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      token,
      body: { key: 'temp', name: 'Temp' },
    });
    const id = create.body.id;
    const r = await request('DELETE', `/api/v1/environments/${id}`, { token });
    expect(r.status).toBe(204);
  });

  it('POST invalid key (uppercase) is 422', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      token,
      body: { key: 'BAD-KEY', name: 'Nope' },
    });
    expect(r.status).toBe(422);
  });

  it('POST without auth is 401', async () => {
    const r = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      body: { key: 'noauth', name: 'No' },
    });
    expect(r.status).toBe(401);
  });
});
