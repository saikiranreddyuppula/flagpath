import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('projects', () => {
  let token;
  let projectId;
  let projectKey;

  beforeAll(async () => {
    token = await adminToken();
  });

  it('POST /projects creates a project with default envs', async () => {
    projectKey = uniqKey('proj');
    const r = await request('POST', '/api/v1/projects', {
      token,
      body: { key: projectKey, name: 'Project Test', description: 'tests' },
    });
    expect(r.status).toBe(201);
    expect(r.body.key).toBe(projectKey);
    projectId = r.body.id;

    const envs = await request('GET', `/api/v1/projects/${projectId}/environments`, { token });
    expect(envs.status).toBe(200);
    const keys = envs.body.items.map(e => e.key).sort();
    expect(keys).toEqual(['dev', 'prod', 'staging']);
  });

  it('GET /projects lists with counts and includes the new project', async () => {
    const r = await request('GET', '/api/v1/projects', { token });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.items)).toBe(true);
    const found = r.body.items.find(p => p.id === projectId);
    expect(found).toBeTruthy();
    expect(found.counts).toBeDefined();
    expect(found.counts.environments).toBeGreaterThanOrEqual(3);
  });

  it('GET /projects/:id returns full project body', async () => {
    const r = await request('GET', `/api/v1/projects/${projectId}`, { token });
    expect(r.status).toBe(200);
    expect(r.body.id).toBe(projectId);
    expect(r.body.key).toBe(projectKey);
  });

  it('GET /projects/:id with bogus id is 404', async () => {
    const r = await request('GET', '/api/v1/projects/01HXFAKEFAKEFAKEFAKEFAKEFAKE', { token });
    expect(r.status).toBe(404);
    expect(errCode(r.body)).toBe('not_found');
  });

  it('POST /projects with duplicate key is 409 project_key_taken', async () => {
    const r = await request('POST', '/api/v1/projects', {
      token,
      body: { key: projectKey, name: 'Dup' },
    });
    expect(r.status).toBe(409);
    expect(errCode(r.body)).toBe('project_key_taken');
  });

  it('POST /projects with invalid slug is 422', async () => {
    const r = await request('POST', '/api/v1/projects', {
      token,
      body: { key: 'BadKey!!', name: 'Nope' },
    });
    expect(r.status).toBe(422);
  });

  it('PATCH /projects/:id updates name', async () => {
    const r = await request('PATCH', `/api/v1/projects/${projectId}`, {
      token,
      body: { name: 'Renamed' },
    });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Renamed');
  });

  it('GET /projects without auth is 401', async () => {
    const r = await request('GET', '/api/v1/projects');
    expect(r.status).toBe(401);
  });

  it('search filter narrows the list', async () => {
    const k = uniqKey('search');
    await request('POST', '/api/v1/projects', { token, body: { key: k, name: 'NeedleProject' } });
    const r = await request('GET', `/api/v1/projects?search=NeedleProject`, { token });
    expect(r.status).toBe(200);
    expect(r.body.items.some(p => p.key === k)).toBe(true);
  });
});
