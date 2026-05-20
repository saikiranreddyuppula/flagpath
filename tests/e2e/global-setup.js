import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = '/Users/saikiranreddy/Documents/projects/opensource/flagstone';
const BACKEND_PORT = 8090;
const FRONTEND_PORT = 5173;
const FLAGSTONE_BIN = `${REPO}/backend/target/debug/flagstone`;
const FRONTEND_DIR = `${REPO}/frontend`;
const LOG_FILE = '/tmp/flagstone-e2e.log';
const VITE_LOG_FILE = '/tmp/flagstone-e2e-vite.log';
const CREDS_FILE = join(__dirname, '.flagstone-creds.json');
const STATE_FILE = join(__dirname, '.flagstone-state.json');

async function waitForHealth(url, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      // not ready yet
    }
    await sleep(500);
  }
  return false;
}

async function killByPort(port) {
  // Best-effort: find and kill any straggler from a prior run.
  try {
    const { execSync } = await import('node:child_process');
    const pids = execSync(`lsof -ti tcp:${port} || true`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    if (pids) {
      for (const pid of pids.split('\n')) {
        try {
          process.kill(Number(pid), 'SIGKILL');
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export default async function globalSetup() {
  const t0 = Date.now();

  // Make sure nothing is sitting on our ports from a previous run.
  await killByPort(BACKEND_PORT);
  await killByPort(FRONTEND_PORT);

  const dataDir = mkdtempSync(join(tmpdir(), 'flagstone-e2e-'));
  const dbPath = join(dataDir, 'flagstone.db');
  try {
    rmSync(LOG_FILE, { force: true });
    rmSync(VITE_LOG_FILE, { force: true });
  } catch {
    // ignore
  }

  // 1) Start the static frontend server (vite preview serves frontend/dist).
  const viteProc = spawn(
    'npx',
    [
      'vite',
      'preview',
      '--port',
      String(FRONTEND_PORT),
      '--host',
      '127.0.0.1',
      '--strictPort',
    ],
    { cwd: FRONTEND_DIR, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const viteLogChunks = [];
  const onViteData = (d) => {
    const s = d.toString();
    viteLogChunks.push(s);
    try {
      writeFileSync(VITE_LOG_FILE, viteLogChunks.join(''));
    } catch {
      // ignore
    }
  };
  viteProc.stdout.on('data', onViteData);
  viteProc.stderr.on('data', onViteData);

  const viteOk = await waitForHealth(`http://127.0.0.1:${FRONTEND_PORT}/`, 80);
  if (!viteOk) {
    try {
      viteProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    throw new Error(`vite preview did not become healthy\n${viteLogChunks.join('')}`);
  }

  // 2) Start the backend in dev-proxy mode pointed at vite preview.
  const env = {
    ...process.env,
    DATABASE_URL: `sqlite://${dbPath}?mode=rwc`,
    BIND_ADDR: `127.0.0.1:${BACKEND_PORT}`,
    JWT_SECRET: 'test-secret-do-not-use',
    JWT_TTL_HOURS: '24',
    LOG_FORMAT: 'text',
    RUST_LOG: 'info,sqlx=warn,hyper=warn,tower_http=warn',
    FLAGSTONE_DEV: '1',
    FLAGSTONE_VITE_URL: `http://127.0.0.1:${FRONTEND_PORT}`,
    SDK_RATE_LIMIT_RPS: '5000',
    SDK_RATE_LIMIT_BURST: '10000',
  };

  const backendProc = spawn(FLAGSTONE_BIN, [], {
    cwd: dataDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let bootstrapPassword = null;
  let buffer = '';
  const onData = (d) => {
    const s = d.toString();
    buffer += s;
    if (!bootstrapPassword) {
      const m = buffer.match(/Bootstrap admin password:\s+(\S+)/);
      if (m) bootstrapPassword = m[1];
    }
    try {
      writeFileSync(LOG_FILE, buffer);
    } catch {
      // ignore
    }
  };
  backendProc.stdout.on('data', onData);
  backendProc.stderr.on('data', onData);

  const backendOk = await waitForHealth(
    `http://127.0.0.1:${BACKEND_PORT}/api/v1/_health`,
    120,
  );
  if (!backendOk) {
    try {
      backendProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    try {
      viteProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    throw new Error(`backend did not become healthy\n${buffer}`);
  }

  // Give the bootstrap log line a beat to flush, then keep polling.
  for (let i = 0; i < 40 && !bootstrapPassword; i++) {
    await sleep(150);
  }

  if (!bootstrapPassword) {
    try {
      backendProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    try {
      viteProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    throw new Error(`did not capture bootstrap password\n${buffer}`);
  }

  // Sanity: confirm we can hit the UI through the backend reverse proxy.
  const proxyHtml = await fetch(`http://127.0.0.1:${BACKEND_PORT}/`).then((r) => r.text());
  if (!proxyHtml.includes('<div id="root">')) {
    try {
      backendProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    try {
      viteProc.kill('SIGKILL');
    } catch {
      // ignore
    }
    throw new Error(
      `backend dev-proxy did not return a Flagstone HTML shell. Got:\n${proxyHtml.slice(0, 200)}`,
    );
  }

  // The bootstrap admin must change password on first use; rotate it now so the
  // tests can log in normally and we still have a record of the original.
  const NEW_ADMIN_PASSWORD = 'TestAdminPwd1!';
  const loginRes = await fetch(`http://127.0.0.1:${BACKEND_PORT}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@flagstone.local',
      password: bootstrapPassword,
    }),
  });
  if (!loginRes.ok) {
    throw new Error(`bootstrap login failed: ${loginRes.status} ${await loginRes.text()}`);
  }
  const loginBody = await loginRes.json();
  const bootstrapToken = loginBody.token;

  const changeRes = await fetch(
    `http://127.0.0.1:${BACKEND_PORT}/api/v1/auth/change-password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bootstrapToken}`,
      },
      body: JSON.stringify({ current: bootstrapPassword, new: NEW_ADMIN_PASSWORD }),
    },
  );
  if (changeRes.status !== 204) {
    throw new Error(
      `bootstrap change-password failed: ${changeRes.status} ${await changeRes.text()}`,
    );
  }

  // Re-login with the new password and seed a project + a server-side API key for SDK tests.
  const loggedIn = await fetch(`http://127.0.0.1:${BACKEND_PORT}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@flagstone.local',
      password: NEW_ADMIN_PASSWORD,
    }),
  }).then((r) => r.json());
  const adminToken = loggedIn.token;

  const projectRaw = await fetch(
    `http://127.0.0.1:${BACKEND_PORT}/api/v1/projects`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        key: 'acme',
        name: 'Acme',
        description: 'E2E test project',
      }),
    },
  ).then((r) => r.json());

  // POST /projects returns a ProjectListItem ({ ...project, counts }) — flatten.
  const project = {
    id: projectRaw.id,
    key: projectRaw.key,
    name: projectRaw.name,
    description: projectRaw.description ?? null,
  };

  // Capture default environments (server seeds dev/staging/prod). API path
  // expects the project UUID, even though the SPA routes by key.
  const envsRes = await fetch(
    `http://127.0.0.1:${BACKEND_PORT}/api/v1/projects/${project.id}/environments`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  );
  const envs = envsRes.ok ? await envsRes.json() : { items: [] };

  // Save credentials + boot info for tests + global teardown.
  const creds = {
    baseURL: `http://127.0.0.1:${BACKEND_PORT}`,
    adminEmail: 'admin@flagstone.local',
    adminPassword: NEW_ADMIN_PASSWORD,
    bootstrapPassword,
    project,
    environments: envs?.items ?? [],
  };
  writeFileSync(CREDS_FILE, JSON.stringify(creds, null, 2));

  const state = {
    backendPid: backendProc.pid,
    vitePid: viteProc.pid,
    dataDir,
    bootMs: Date.now() - t0,
  };
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

  // Detach the children so node doesn't keep them alive in fancy ways; we
  // explicitly tear them down in global-teardown.
  backendProc.unref();
  viteProc.unref();

  // eslint-disable-next-line no-console
  console.log(
    `[e2e] booted backend (pid=${backendProc.pid}) + vite preview (pid=${viteProc.pid}) in ${state.bootMs}ms`,
  );
}
