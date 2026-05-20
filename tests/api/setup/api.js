// Thin HTTP helper used by the spec files.
//
// Reads `API_BASE_URL` from process.env (set by the global setup). Returns a
// `{ status, headers, body }` triple. `body` is the parsed JSON when content
// looks like JSON, otherwise the raw string.

const BASE = () => process.env.API_BASE_URL || 'http://127.0.0.1:8091';

export async function request(method, path, opts = {}) {
  const url = `${BASE()}${path.startsWith('/') ? '' : '/'}${path}`;
  const headers = { ...(opts.headers || {}) };
  let body;
  if (opts.body !== undefined && opts.body !== null) {
    if (typeof opts.body === 'string') {
      body = opts.body;
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
    } else {
      body = JSON.stringify(opts.body);
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
    }
  }
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }
  const init = { method, headers, body };
  if (opts.signal) init.signal = opts.signal;
  if (opts.redirect) init.redirect = opts.redirect;
  if (opts.compress === false) {
    // Allow opting-out of automatic decompression by passing through raw.
    // node fetch automatically decompresses gzip already.
  }
  const res = await fetch(url, init);
  const ct = res.headers.get('content-type') || '';
  let parsed;
  if (res.status === 204 || res.status === 304) {
    parsed = null;
  } else if (ct.includes('application/json')) {
    parsed = await res.json().catch(() => null);
  } else {
    parsed = await res.text().catch(() => '');
  }
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    body: parsed,
  };
}

export async function login(email, password) {
  const res = await request('POST', '/api/v1/auth/login', {
    body: { email, password },
  });
  if (res.status !== 200) {
    throw new Error(`login failed status=${res.status} body=${JSON.stringify(res.body)}`);
  }
  return res.body.token;
}

// Module-level cache so 14 spec files don't issue 14 separate logins for the
// bootstrap admin — that runs into the per-email login throttle (30/min) and
// is also just wasteful. Tokens are JWTs with a 24h TTL, well past any test
// run, so a single cached token is fine across all suites.
let _cachedAdminToken = null;

export async function adminToken() {
  if (_cachedAdminToken) return _cachedAdminToken;
  const email = process.env.BOOTSTRAP_EMAIL || 'admin@flagstone.local';
  const password = process.env.BOOTSTRAP_PASSWORD;
  if (!password) {
    throw new Error('BOOTSTRAP_PASSWORD not set in env');
  }
  _cachedAdminToken = await login(email, password);
  return _cachedAdminToken;
}

export function _resetAdminTokenCache() {
  _cachedAdminToken = null;
}

// errCode pulls "error.code" out of the nested error envelope the backend
// returns. The API.md spec documents a flat envelope but the implementation
// nests under `error: { code, message, details }`. The helper handles both
// shapes so failing-to-match isn't a false positive when a future server tweak
// flips the shape.
export function errCode(body) {
  if (!body || typeof body !== 'object') return null;
  if (typeof body.error === 'string') return body.error;
  if (body.error && typeof body.error === 'object') {
    return body.error.code || null;
  }
  return null;
}

let counter = 0;
export function uniqKey(prefix) {
  counter += 1;
  return `${prefix}-${process.hrtime.bigint().toString(36).slice(-8)}-${counter}`;
}
