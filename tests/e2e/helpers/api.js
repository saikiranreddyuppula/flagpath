import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CREDS_FILE = join(__dirname, '..', '.flagstone-creds.json');

export function loadCreds() {
  return JSON.parse(readFileSync(CREDS_FILE, 'utf-8'));
}

export function getBaseURL() {
  return loadCreds().baseURL;
}

// Cache the admin login response across test files. The backend now enforces
// a per-email login throttle (30/min) and per-IP throttle (60/min); without
// caching, every spec issues its own login and a full Playwright run blows
// past the per-email limit. JWTs are 24h so a single cached token is fine
// for the entire run.
let _cachedAdminLogin = null;
let _cachedAdminBaseURL = null;

export async function adminLogin(baseURL = getBaseURL()) {
  if (_cachedAdminLogin && _cachedAdminBaseURL === baseURL) return _cachedAdminLogin;
  const creds = loadCreds();
  const res = await fetch(`${baseURL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: creds.adminEmail, password: creds.adminPassword }),
  });
  if (!res.ok) {
    throw new Error(`admin login failed: ${res.status} ${await res.text()}`);
  }
  _cachedAdminLogin = await res.json();
  _cachedAdminBaseURL = baseURL;
  return _cachedAdminLogin;
}

export function makeApi(token, baseURL = getBaseURL()) {
  async function request(path, { method = 'GET', body, headers = {} } = {}) {
    // Match `/api/...` exactly (full path supplied). Don't be fooled by paths
    // like `/api-keys/...` which need the `/api/v1` prefix.
    const isAlreadyPrefixed = path === '/api' || path.startsWith('/api/');
    const url = isAlreadyPrefixed ? `${baseURL}${path}` : `${baseURL}/api/v1${path}`;
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) {
      const msg = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
      const err = new Error(`${method} ${path} -> ${res.status} ${msg}`);
      err.status = res.status;
      err.body = parsed;
      throw err;
    }
    return { status: res.status, headers: res.headers, body: parsed };
  }
  request.get = (path, opts) => request(path, { ...opts, method: 'GET' });
  request.post = (path, body, opts) => request(path, { ...opts, method: 'POST', body });
  request.patch = (path, body, opts) => request(path, { ...opts, method: 'PATCH', body });
  request.del = (path, opts) => request(path, { ...opts, method: 'DELETE' });
  return request;
}

export async function makeAdminApi(baseURL = getBaseURL()) {
  const { token } = await adminLogin(baseURL);
  return { token, api: makeApi(token, baseURL) };
}

export async function getProject() {
  return loadCreds().project;
}

export async function getEnvironments() {
  return loadCreds().environments;
}

export function uniqueKey(prefix) {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${t}${r}`.toLowerCase();
}

// Note: the API uses the project's UUID id for the path, even though the SPA
// URL uses the project key. We always pass the id here. Tests can read both
// from `creds.project`.
export async function ensureBoolFlag(api, projectId, key, name, extra = {}) {
  return api.post(`/projects/${projectId}/flags`, {
    key,
    name,
    description: extra.description || '',
    kind: 'bool',
    variants: { on: true, off: false },
    default_variant: 'off',
    client_visible: true,
    tags: extra.tags || [],
    prerequisites: [],
  });
}

export async function createSegment(api, projectId, key, name, conditions) {
  return api.post(`/projects/${projectId}/segments`, {
    key,
    name,
    description: '',
    conditions,
  });
}

export async function createServerKey(api, projectId, environmentId, name) {
  return api.post(`/projects/${projectId}/api-keys`, {
    name,
    kind: 'server',
    environment_id: environmentId,
  });
}
