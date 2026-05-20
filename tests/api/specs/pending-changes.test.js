import { describe, it, expect, beforeAll } from 'vitest';
import { request, adminToken, login, errCode, uniqKey } from '../setup/api.js';

describe('pending changes (approval workflow)', () => {
  let adminTok;
  let memberTok;
  let memberEmail;
  let memberPw;
  let projectId;
  let approvalEnvId;
  let flagId;

  beforeAll(async () => {
    adminTok = await adminToken();

    memberEmail = `${uniqKey('member')}@flagstone.test`;
    memberPw = 'MemberPass1234';
    await request('POST', '/api/v1/users', {
      token: adminTok,
      body: { email: memberEmail, role: 'member', initial_password: memberPw },
    });
    // Newly-created users land with must_change_password=true and the JWT
    // middleware gates them out of every non-/auth route. Rotate the password
    // once so the member token can actually exercise the API.
    const tempTok = await login(memberEmail, memberPw);
    const newMemberPw = 'MemberPass-Rotated-9876';
    const ch = await request('POST', '/api/v1/auth/change-password', {
      token: tempTok,
      body: { current: memberPw, new: newMemberPw },
    });
    if (ch.status !== 204) {
      throw new Error(`member change-password failed: ${ch.status} ${JSON.stringify(ch.body)}`);
    }
    memberPw = newMemberPw;
    memberTok = await login(memberEmail, memberPw);

    const p = await request('POST', '/api/v1/projects', {
      token: adminTok,
      body: { key: uniqKey('proj-pend'), name: 'Pending' },
    });
    projectId = p.body.id;

    const newEnv = await request('POST', `/api/v1/projects/${projectId}/environments`, {
      token: adminTok,
      body: { key: 'prod-protected', name: 'Prod (protected)', require_approval: true },
    });
    approvalEnvId = newEnv.body.id;

    const f = await request('POST', `/api/v1/projects/${projectId}/flags`, {
      token: adminTok,
      body: {
        key: 'pend-flag',
        name: 'Pend',
        kind: 'bool',
        variants: { on: true, off: false },
        default_variant: 'off',
      },
    });
    flagId = f.body.id;
  });

  it('toggle on require_approval env returns 202 with pending_change_id', async () => {
    const r = await request('POST', `/api/v1/flags/${flagId}/toggle`, {
      token: memberTok,
      body: { environment_id: approvalEnvId, enabled: true },
    });
    expect(r.status).toBe(202);
    expect(r.body.status).toBe('pending');
    expect(typeof r.body.pending_change_id).toBe('string');
  });

  it('GET /pending-changes lists the pending entry', async () => {
    const r = await request('GET', '/api/v1/pending-changes?status=pending', { token: adminTok });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(1);
  });

  it('approving own pending change is 409 self_approval', async () => {
    const list = await request('GET', '/api/v1/pending-changes?status=pending', {
      token: memberTok,
    });
    const mine = list.body.items.find(p => p.flag_id === flagId);
    const r = await request('POST', `/api/v1/pending-changes/${mine.id}/approve`, {
      token: memberTok,
    });
    expect(r.status).toBe(409);
    expect(errCode(r.body)).toBe('self_approval');
  });

  it('admin approves and the toggle is applied', async () => {
    const list = await request('GET', '/api/v1/pending-changes?status=pending', {
      token: adminTok,
    });
    const target = list.body.items.find(p => p.flag_id === flagId);
    const r = await request('POST', `/api/v1/pending-changes/${target.id}/approve`, {
      token: adminTok,
    });
    expect(r.status).toBe(200);
    expect(r.body.pending_change.status).toBe('approved');
    const flag = await request('GET', `/api/v1/flags/${flagId}`, { token: adminTok });
    expect(flag.body.states['prod-protected'].enabled).toBe(true);
  });

  it('rejecting a pending change records reason', async () => {
    // Make a fresh pending change first.
    await request('POST', `/api/v1/flags/${flagId}/toggle`, {
      token: memberTok,
      body: { environment_id: approvalEnvId, enabled: false },
    });
    const list = await request('GET', '/api/v1/pending-changes?status=pending', {
      token: adminTok,
    });
    const target = list.body.items.find(p => p.flag_id === flagId);
    const r = await request('POST', `/api/v1/pending-changes/${target.id}/reject`, {
      token: adminTok,
      body: { reason: 'Wrong env' },
    });
    expect(r.status).toBe(200);
    expect(r.body.pending_change.status).toBe('rejected');
    expect(r.body.pending_change.reject_reason).toBe('Wrong env');
  });

  it('approve on already-approved is 409', async () => {
    const list = await request('GET', '/api/v1/pending-changes?status=approved', {
      token: adminTok,
    });
    if (list.body.items.length === 0) return; // nothing to test
    const target = list.body.items[0];
    const r = await request('POST', `/api/v1/pending-changes/${target.id}/approve`, {
      token: adminTok,
    });
    expect(r.status).toBe(409);
  });

  it('approve on missing id is 404', async () => {
    const r = await request('POST', '/api/v1/pending-changes/01HXFAKEFAKE/approve', {
      token: adminTok,
    });
    expect(r.status).toBe(404);
  });
});
