#!/usr/bin/env bash
# Flagstone production build — produces a single self-contained binary.
# 1. Builds the React UI (frontend/dist).
# 2. Builds the SDK core WASM (sdks/core-go/dist/core.wasm).
# 3. Builds the Rust backend in release mode, embedding both artefacts.
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

echo "[1/3] frontend build"
( cd frontend && npm install --silent && npm run build )

echo "[2/3] sdk core wasm build"
( cd sdks/core-go && make wasm ) || echo "(wasm build skipped — TinyGo / go wasm not available)"

echo "[3/3] backend release build"
( cd backend && cargo build --release )

BIN="$REPO_ROOT/backend/target/release/flagstone"
if [[ -x "$BIN" ]]; then
  echo "Built: $BIN ($(du -h "$BIN" | cut -f1))"
else
  echo "WARN: expected binary at $BIN not found"
  exit 1
fi
