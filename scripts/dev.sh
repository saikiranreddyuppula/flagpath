#!/usr/bin/env bash
# Flagstone dev runner — single-port fullstack workflow.
# Boots Vite (frontend) in the background and `cargo run` (backend) in the
# foreground. The Rust backend reverse-proxies non-/api requests to Vite,
# so you only ever point your browser at http://localhost:8080.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

VITE_PID=""
cleanup() {
  if [[ -n "$VITE_PID" ]] && kill -0 "$VITE_PID" 2>/dev/null; then
    kill "$VITE_PID" 2>/dev/null || true
    wait "$VITE_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Start Vite in the background.
echo "[flagstone] starting Vite on 127.0.0.1:5173"
( cd frontend && npm run dev >/tmp/flagstone-vite.log 2>&1 ) &
VITE_PID=$!

# Give Vite a moment to bind so the first request through the proxy works.
for i in $(seq 1 20); do
  if curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5173 | grep -q '^[23]'; then
    break
  fi
  sleep 0.25
done

echo "[flagstone] starting Rust backend on :8080 (FLAGSTONE_DEV=1)"
cd backend
FLAGSTONE_DEV=1 cargo run
