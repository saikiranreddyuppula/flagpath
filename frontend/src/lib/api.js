import { useAuthStore } from '@/store/auth';

/**
 * Thrown by `apiFetch` on non-2xx responses. Carries the HTTP `status`, the
 * server's `code`/`message`/`details` (parsed from the `{error: {...}}`
 * envelope when present), and the raw response body for debugging.
 *
 * Callers should branch on `err.status` (cheap) or `err.code` (precise) to
 * render inline copy — never on `err.message.includes(...)`.
 */
export class ApiFetchError extends Error {
  constructor({ status, code, message, details, raw }) {
    super(message || code || `${status}`);
    this.name = 'ApiFetchError';
    this.status = status;
    this.code = code || null;
    this.details = details || null;
    this.raw = raw || null;
  }
}

/**
 * Tiny fetch wrapper that:
 *   - Prefixes `/api/v1` for paths that don't already start with `/api`.
 *   - Attaches the auth JWT from `useAuthStore`.
 *   - Throws `ApiFetchError` with structured fields on non-2xx.
 *   - Auto-redirects to `/login` on 401 — UNLESS `skipAuthRedirect: true`
 *     is passed (useful for the login form itself, change-password flows,
 *     and any UI that wants to render the 401 inline rather than bouncing).
 */
export async function apiFetch(
  path,
  { method = 'GET', body, headers = {}, skipAuthRedirect = false } = {},
) {
  const token = useAuthStore.getState().token;
  // The "is this already a full /api/... path?" check has to be precise —
  // resource segments like `/api-keys/...` accidentally match `startsWith('/api')`,
  // which used to silently route them to the SPA fallback (returning index.html
  // with HTTP 200) and make mutations look successful while doing nothing.
  const alreadyPrefixed = path === '/api' || path.startsWith('/api/');
  const url = alreadyPrefixed ? path : `/api/v1${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  // Parse body once — try JSON envelope, fall back to text.
  let raw;
  let parsed = null;
  try {
    raw = await res.text();
    if (raw && raw.length > 0) {
      try { parsed = JSON.parse(raw); } catch { /* not JSON */ }
    }
  } catch { /* body unavailable */ }

  if (!res.ok) {
    const env = parsed?.error || parsed || {};
    const code = typeof env === 'object' ? env.code || null : null;
    const message =
      (typeof env === 'object' && env.message) ||
      (typeof parsed === 'string' && parsed) ||
      `${res.status} ${res.statusText}`;
    const details = (typeof env === 'object' && env.details) || null;

    if (res.status === 401 && !skipAuthRedirect) {
      useAuthStore.getState().clearAuth();
      if (location.pathname !== '/login') location.assign('/login');
    }

    throw new ApiFetchError({ status: res.status, code, message, details, raw });
  }

  return parsed;
}
