import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../..');
const BACKEND_DIR = join(REPO_ROOT, 'backend');

export async function startServer({ port = 8091, sdkRateLimitRps = 1000, sdkRateLimitBurst = 2000 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'flagpath-api-'));
  const dbPath = join(dir, 'flagpath.db');
  const env = {
    ...process.env,
    DATABASE_URL: `sqlite://${dbPath}?mode=rwc`,
    BIND_ADDR: `127.0.0.1:${port}`,
    JWT_SECRET: 'api-integration-test',
    JWT_TTL_HOURS: '24',
    LOG_FORMAT: 'text',
    RUST_LOG: 'info,sqlx=warn,hyper=warn,tower_http=warn',
    SDK_RATE_LIMIT_RPS: String(sdkRateLimitRps),
    SDK_RATE_LIMIT_BURST: String(sdkRateLimitBurst),
  };

  // Tests use a disposable database and capture its bootstrap value in memory.
  delete env.BOOTSTRAP_PASSWORD_FILE;
  const proc = spawn(
    'cargo',
    ['run', '--quiet', '--locked', '--no-default-features'],
    {
      cwd: BACKEND_DIR,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let bootstrapPassword = null;
  let buffer = '';

  const onData = (d) => {
    const s = d.toString();
    buffer += s;
    if (!bootstrapPassword) {
      const m = buffer.match(/Bootstrap admin password:\s+(\S+)/);
      if (m) bootstrapPassword = m[1];
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);

  const baseURL = `http://127.0.0.1:${port}`;
  let healthy = false;
  for (let i = 0; i < 180; i++) {
    try {
      const r = await fetch(`${baseURL}/api/v1/_health`);
      if (r.ok) { healthy = true; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  if (!healthy) {
    try { proc.kill('SIGKILL'); } catch {}
    throw new Error(`server did not become healthy on ${baseURL} (exit ${proc.exitCode})`);
  }
  // Give the bootstrap log a beat to flush.
  for (let i = 0; i < 30 && !bootstrapPassword; i++) {
    await new Promise(r => setTimeout(r, 200));
  }
  if (!bootstrapPassword) {
    try { proc.kill('SIGKILL'); } catch {}
    throw new Error('did not capture bootstrap password');
  }

  return {
    proc,
    baseURL,
    bootstrapPassword,
    bootstrapEmail: 'admin@flagpath.local',
    cleanup() {
      try { proc.kill('SIGTERM'); } catch {}
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}
