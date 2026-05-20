import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, errCode, uniqKey } from '../setup/api.js';

describe('prerequisites', () => {
  let token;
  let projectId;
  let billingId;
  let checkoutId;

  beforeAll(async () => {
    token = await adminToken();
    const p = await request('POST', '/api/v1/projects', {
      token,
      body: { key: uniqKey('proj-prereq'), name: 'Prereq' },
    });
    projectId = p.body.id;
    const billing = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'billing-v2',
        name: 'Billing',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    billingId = billing.body.id;
    const checkout = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token,
      body: {
        key: 'checkout-pre',
        name: 'Checkout',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    checkoutId = checkout.body.id;
  });

  it('PATCH adds a prerequisite to a flag', async () => {
    const r = await request('PATCH', `/api/v1/flags/${checkoutId}`, {
      token,
      body: {
        prerequisites: [{ flag_key: 'billing-v2', variant: 'on' }],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body.prerequisites).toHaveLength(1);
    expect(r.body.prerequisites[0].flag_key).toBe('billing-v2');
  });

  it('PATCH detects a prerequisite cycle', async () => {
    // Make billing-v2 depend on checkout-pre — should be a cycle since
    // checkout-pre already depends on billing-v2 (set above).
    const r = await request('PATCH', `/api/v1/flags/${billingId}`, {
      token,
      body: {
        prerequisites: [{ flag_key: 'checkout-pre', variant: 'on' }],
      },
    });
    expect(r.status).toBe(409);
    expect(errCode(r.body)).toBe('prerequisite_cycle');
  });

  it('PATCH self-referencing prereq is detected as cycle', async () => {
    const r = await request('PATCH', `/api/v1/flags/${billingId}`, {
      token,
      body: {
        prerequisites: [{ flag_key: 'billing-v2', variant: 'on' }],
      },
    });
    expect(r.status).toBe(409);
    expect(errCode(r.body)).toBe('prerequisite_cycle');
  });

  it('GET flag returns prerequisites array', async () => {
    const r = await request('GET', `/api/v1/flags/${checkoutId}`, { token });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.prerequisites)).toBe(true);
    expect(r.body.prerequisites.length).toBe(1);
  });

  it('PATCH with empty prerequisites clears them', async () => {
    const r = await request('PATCH', `/api/v1/flags/${checkoutId}`, {
      token,
      body: { prerequisites: [] },
    });
    expect(r.status).toBe(200);
    expect(r.body.prerequisites).toEqual([]);
  });
});
