"""Tests for the WASM evaluator. Skips cleanly when core.wasm is absent or
when the artifact is the wrong ABI (Go js/wasm fallback rather than TinyGo
WASI)."""
from __future__ import annotations

from pathlib import Path

import pytest

from flagstone.eval import find_default_wasm

WASM = find_default_wasm()
SKIP_MISSING = (
    "core.wasm missing - run `make -C sdks/core-go wasm` to build the evaluator"
)
SKIP_ABI = (
    "core.wasm is the Go js/wasm fallback build (gojs ABI); install TinyGo "
    "and rerun `make -C sdks/core-go wasm` to produce a WASI build"
)


def _abi(path: Path) -> str:
    head = path.read_bytes()[:8192]
    if b"gojs" in head:
        return "gojs"
    if b"wasi_snapshot_preview1" in head:
        return "wasi"
    return "unknown"


def _skip_reason() -> str | None:
    if WASM is None:
        return SKIP_MISSING
    if _abi(WASM) != "wasi":
        return SKIP_ABI
    try:
        import wasmtime  # noqa: F401
    except Exception:
        return "wasmtime not installed"
    return None


SKIP = _skip_reason()


@pytest.mark.skipif(SKIP is not None, reason=SKIP or "")
def test_evaluator_loads_and_evaluates() -> None:
    from flagstone.eval import WasmEvaluator

    ev = WasmEvaluator()
    ev.load(WASM)  # type: ignore[arg-type]
    ruleset = {
        "flags": [
            {
                "key": "demo",
                "kind": "bool",
                "variants": {"on": True, "off": False},
                "default_variant": "off",
                "state": {"enabled": True, "rules": []},
            }
        ],
        "segments": [],
    }
    out = ev.evaluate(ruleset, "demo", {"userId": "u1"})
    assert isinstance(out, dict)
    assert "variant" in out
