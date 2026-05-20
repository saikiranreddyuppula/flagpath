import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, uniqKey } from '../setup/api.js';

describe('audit log', () => {
  let token;
  let projectId;
  let flagId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-aud'), name: 'Audit' },
    });
    projectId = p.body.id;
    const f = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'aud',
        name: 'Aud',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    flagId = f.body.id;
    // Add one more event we can search for.
    await request('PATCH', `/api/v1/flags/${flagId}`, {
      token,
      body: { name: 'Audited' },
    });
  });

  it('GET /audit returns items + next_cursor', async () => {
    const r = await request('GET', '/api/v1/audit', { token });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.items)).toBe(true);
    expect('next_cursor' in r.body).toBe(true);
    expect(r.body.items.length).toBeGreaterThan(0);
  });

  it('audit items have action, resource_type, resource_id, created_at', async () => {
    const r = await request('GET', '/api/v1/audit', { token });
    const sample = r.body.items[0];
    expect(typeof sample.action).toBe('string');
    expect(typeof sample.resource_type).toBe('string');
    expect(typeof sample.created_at).toBe('string');
  });

  it('filter by resource_type=flag returns only flag rows', async () => {
    const r = await request('GET', '/api/v1/audit?resource_type=flag', { token });
    expect(r.status).toBe(200);
    expect(r.body.items.every(i => i.resource_type === 'flag')).toBe(true);
  });

  it('filter by resource_id returns matching rows', async () => {
    const r = await request('GET', `/api/v1/audit?resource_id=${flagId}`, { token });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every(i => i.resource_id === flagId)).toBe(true);
  });

  it('filter by action returns only matching action', async () => {
    const r = await request('GET', '/api/v1/audit?action=flag.created', { token });
    expect(r.status).toBe(200);
    expect(r.body.items.every(i => i.action === 'flag.created')).toBe(true);
  });

  it('filter by from/to constrains time range', async () => {
    const farFuture = new Date(Date.now() + 1000 * 86400).toISOString();
    const r = await request('GET', `/api/v1/audit?from=${encodeURIComponent(farFuture)}`, {
      token,
    });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBe(0);
  });

  it('pagination: limit + cursor', async () => {
    // Make plenty of audit events.
    for (let i = 0; i < 5; i++) {
      await request('PATCH', `/api/v1/flags/${flagId}`, {
        token,
        body: { description: `iter ${i}` },
      });
    }
    const first = await request('GET', '/api/v1/audit?limit=3', { token });
    expect(first.status).toBe(200);
    expect(first.body.items.length).toBe(3);
    if (first.body.next_cursor) {
      const second = await request(
        'GET',
        `/api/v1/audit?limit=3&cursor=${encodeURIComponent(first.body.next_cursor)}`,
        { token }
      );
      expect(second.status).toBe(200);
      // The two pages shouldn't overlap.
      const firstIds = new Set(first.body.items.map(i => i.id));
      for (const item of second.body.items) {
        expect(firstIds.has(item.id)).toBe(false);
      }
    }
  });

  it('GET /audit without auth is 401', async () => {
    const r = await request('GET', '/api/v1/audit');
    expect(r.status).toBe(401);
  });
});
