"""WASM evaluator host for the Python SDK.

Loads ``core.wasm`` (produced by ``sdks/core-go``) via ``wasmtime`` and exposes
:func:`evaluate`. Calling convention follows ``sdks/core-go/wasm-host.md``:

  1. ``alloc(len) -> ptr``
  2. write JSON ``{ruleset, flag_key, context}`` at ``ptr``
  3. ``evaluate_call(ptr, len) -> packed i64`` (high 32 bits = out_ptr, low 32
     bits = out_len)
  4. read output, JSON-parse, return.
  5. ``dealloc(ptr, len)`` for each buffer.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Mapping, Optional


class WasmEvaluator:
    """Loads core.wasm and exposes ``evaluate``."""

    def __init__(self) -> None:
        self._engine = None
        self._store = None
        self._instance = None
        self._memory = None
        self._alloc = None
        self._dealloc = None
        self._eval = None

    def load(self, wasm_path: str | Path) -> None:
        try:
            import wasmtime  # type: ignore
        except ImportError as exc:  # pragma: no cover - import-time
            raise RuntimeError(
                "wasmtime is required: pip install wasmtime"
            ) from exc

        path = Path(wasm_path)
        if not path.exists():
            raise FileNotFoundError(
                f"core.wasm not found at {path} - run "
                "`make -C sdks/core-go wasm` to build it."
            )

        engine = wasmtime.Engine()
        store = wasmtime.Store(engine)
        wasi_config = wasmtime.WasiConfig()
        wasi_config.inherit_stdout()
        wasi_config.inherit_stderr()
        store.set_wasi(wasi_config)

        linker = wasmtime.Linker(engine)
        linker.define_wasi()

        module = wasmtime.Module.from_file(engine, str(path))
        instance = linker.instantiate(store, module)

        exports = instance.exports(store)
        self._engine = engine
        self._store = store
        self._instance = instance
        self._memory = exports["memory"]
        self._alloc = exports["alloc"]
        self._eval = exports["evaluate_call"]
        try:
            self._dealloc = exports["dealloc"]
        except KeyError:
            self._dealloc = None
        # Reactor _start (no-op for command modules).
        try:
            start = exports["_start"]
            start(store)
        except KeyError:
            pass

    def evaluate(
        self,
        ruleset: Mapping[str, Any],
        flag_key: str,
        context: Optional[Mapping[str, Any]] = None,
    ) -> dict:
        if self._instance is None:
            raise RuntimeError("WASM not loaded; call load() first")
        store = self._store
        payload = json.dumps(
            {"ruleset": ruleset, "flag_key": flag_key, "context": context or {}}
        ).encode("utf-8")
        in_ptr = int(self._alloc(store, len(payload)))
        mem = self._memory
        data_ptr = mem.data_ptr(store)
        data_len = mem.data_len(store)
        if in_ptr + len(payload) > data_len:
            raise RuntimeError("alloc returned out-of-range pointer")
        # Write the bytes via ctypes view.
        for i, b in enumerate(payload):
            data_ptr[in_ptr + i] = b
        packed = int(self._eval(store, in_ptr, len(payload)))
        out_ptr = (packed >> 32) & 0xFFFFFFFF
        out_len = packed & 0xFFFFFFFF
        # Read output bytes.
        view = bytes(mem.read(store, out_ptr, out_ptr + out_len))
        if self._dealloc is not None:
            try:
                self._dealloc(store, in_ptr, len(payload))
                self._dealloc(store, out_ptr, out_len)
            except Exception:  # pragma: no cover - best-effort
                pass
        return json.loads(view.decode("utf-8"))


def find_default_wasm() -> Optional[Path]:
    """Best-effort search for the bundled core.wasm during local dev."""
    here = Path(__file__).resolve().parent
    guess = here.parent.parent / "core-go" / "dist" / "core.wasm"
    if guess.exists():
        return guess
    return None
