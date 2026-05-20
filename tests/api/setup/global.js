// Global vitest setup — boots one Flagstone server shared by every spec.
//
// Spec files all see the same DB, so each test that needs isolation creates
// its own project (with a unique key) and works inside that project.

import { startServer } from './start-server.js';

let handle = null;

export async function setup() {
  const port = Number(process.env.FLAGSTONE_API_PORT || 8091);
  // Production-like SDK rate limit. The rate-limit spec spins up its own
  // server with much lower limits to verify 429 behavior — see
  // specs/rate-limits.test.js.
  const sdkRateLimitRps = Number(process.env.SDK_RATE_LIMIT_RPS || 1000);
  const sdkRateLimitBurst = Number(process.env.SDK_RATE_LIMIT_BURST || 2000);
  handle = await startServer({ port, sdkRateLimitRps, sdkRateLimitBurst });
  process.env.API_BASE_URL = handle.baseURL;
  process.env.BOOTSTRAP_EMAIL = handle.bootstrapEmail;
  process.env.BOOTSTRAP_PASSWORD = handle.bootstrapPassword;
  process.env.SDK_RATE_LIMIT_RPS = String(sdkRateLimitRps);
  process.env.SDK_RATE_LIMIT_BURST = String(sdkRateLimitBurst);

  // The bootstrap admin lands with must_change_password=true, and the JWT
  // middleware locks every non-/auth route until that flag is cleared. Do the
  // forced password change once here so every spec sees a fully-unlocked
  // admin and can hit any endpoint with the cached admin token.
  await rotateBootstrapPassword(handle);
}

async function rotateBootstrapPassword(h) {
  const loginRes = await fetch(`${h.baseURL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: h.bootstrapEmail, password: h.bootstrapPassword }),
  });
  if (!loginRes.ok) throw new Error(`bootstrap login failed: ${loginRes.status}`);
  const { token } = await loginRes.json();
  const newPassword = 'FlagstoneTest!Pwd-' + Math.random().toString(36).slice(2, 10);
  const chRes = await fetch(`${h.baseURL}/api/v1/auth/change-password`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      current: h.bootstrapPassword,
      new: newPassword,
    }),
  });
  if (!chRes.ok) {
    const body = await chRes.text();
    throw new Error(`change-password failed: ${chRes.status} ${body}`);
  }
  process.env.BOOTSTRAP_PASSWORD = newPassword;
  // Mutate the handle so any later refs read the new value too.
  h.bootstrapPassword = newPassword;
}

export async function teardown() {
  if (handle) handle.cleanup();
}
