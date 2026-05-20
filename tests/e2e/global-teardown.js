import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = join(__dirname, '.flagstone-state.json');
const CREDS_FILE = join(__dirname, '.flagstone-creds.json');

function killTree(pid) {
  if (!pid) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // already gone
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    // ignore
  }
  setTimeout(() => {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }, 800).unref();
}

export default async function globalTeardown() {
  let state = null;
  try {
    state = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  } catch {
    return;
  }
  killTree(state.backendPid);
  killTree(state.vitePid);
  // Best-effort cleanup of leftover ports.
  try {
    const { execSync } = await import('node:child_process');
    execSync(
      'lsof -ti tcp:8090 tcp:5173 2>/dev/null | xargs -r kill -9 2>/dev/null || true',
      { stdio: 'ignore', shell: '/bin/sh' },
    );
  } catch {
    // ignore
  }
  if (state.dataDir) {
    try {
      rmSync(state.dataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  try {
    rmSync(STATE_FILE, { force: true });
    rmSync(CREDS_FILE, { force: true });
  } catch {
    // ignore
  }
}
