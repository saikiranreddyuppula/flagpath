// WASM evaluator host. Loads sdks/core-go/dist/core.wasm and exposes
// evaluate(ruleset, flagKey, ctx).
//
// Calling convention (per sdks/core-go/wasm-host.md, see CONTEXT.md):
//   1. allocate input bytes via exports.alloc(len) -> ptr.
//   2. write JSON bytes into linear memory at ptr.
//   3. call exports.evaluate_call(ptr, len) -> packed (out_ptr<<32 | out_len)
//      OR (in some variants) sets two i32 globals; we support the packed-i64
//      form because that is the canonical doc-described convention.
//   4. read output bytes, JSON.parse them, return result.
//   5. dealloc(ptr,len) for both input and output buffers.

const TEXT_ENC = new TextEncoder();
const TEXT_DEC = new TextDecoder();

export class WasmEvaluator {
  constructor() {
    this.instance = null;
    this.memory = null;
    this.exports = null;
  }

  async loadFromBuffer(bytes) {
    const importObject = makeImports();
    const { instance } = await WebAssembly.instantiate(bytes, importObject);
    this.instance = instance;
    this.exports = instance.exports;
    this.memory = this.exports.memory;
    if (!this.memory) {
      throw new Error("flagstone core.wasm missing exported memory");
    }
    if (typeof this.exports.alloc !== "function" || typeof this.exports.evaluate_call !== "function") {
      throw new Error("flagstone core.wasm missing required exports (alloc / evaluate_call)");
    }
    if (typeof this.exports._start === "function") {
      try { this.exports._start(); } catch { /* ignore reactor */ }
    }
  }

  async loadFromUrl(url, fetchImpl) {
    const f = fetchImpl ?? globalThis.fetch?.bind(globalThis);
    if (!f) throw new Error("fetch not available");
    const res = await f(url);
    if (!res.ok) throw new Error(`fetch ${url} failed: ${res.status}`);
    const buf = await res.arrayBuffer();
    await this.loadFromBuffer(buf);
  }

  evaluate(ruleset, flagKey, context) {
    if (!this.exports) throw new Error("WASM not loaded");
    const payload = JSON.stringify({ ruleset, flag_key: flagKey, context: context ?? {} });
    const bytes = TEXT_ENC.encode(payload);
    const ptr = this.exports.alloc(bytes.length);
    new Uint8Array(this.memory.buffer, ptr, bytes.length).set(bytes);
    const packed = this.exports.evaluate_call(ptr, bytes.length);
    let outPtr, outLen;
    if (typeof packed === "bigint") {
      outPtr = Number(packed >> 32n);
      outLen = Number(packed & 0xffffffffn);
    } else if (typeof packed === "number") {
      // Some toolchains return just a pointer to a length-prefixed struct,
      // or rely on a `last_len` global. Try the global path.
      outPtr = packed;
      outLen = (this.exports.last_len?.value ?? 0) | 0;
    } else {
      throw new Error("unexpected return type from evaluate_call");
    }
    const view = new Uint8Array(this.memory.buffer, outPtr, outLen);
    const out = TEXT_DEC.decode(view);
    if (typeof this.exports.dealloc === "function") {
      try { this.exports.dealloc(ptr, bytes.length); } catch { /* ignore */ }
      try { this.exports.dealloc(outPtr, outLen); } catch { /* ignore */ }
    }
    return JSON.parse(out);
  }
}

// Minimal WASI shim for Go-compiled WASM. Provides only the syscalls a pure
// evaluator needs (clock, random, panic-style fd_write to stderr).
function makeImports() {
  const memory = { buffer: null };
  const wasi = {
    fd_write: (fd, iovs, iovsLen, nwritten) => {
      // best-effort: we don't write anything.
      return 0;
    },
    proc_exit: (code) => { /* swallow */ },
    random_get: (buf, len) => {
      const view = new Uint8Array(memory.buffer ?? new ArrayBuffer(0), buf, len);
      crypto.getRandomValues(view);
      return 0;
    },
    clock_time_get: (id, precision, timePtr) => {
      const ns = BigInt(Date.now()) * 1000000n;
      const dv = new DataView(memory.buffer ?? new ArrayBuffer(8));
      dv.setBigUint64(timePtr, ns, true);
      return 0;
    },
    environ_sizes_get: () => 0,
    environ_get: () => 0,
    args_sizes_get: () => 0,
    args_get: () => 0,
  };
  const env = {
    abort: () => { throw new Error("wasm aborted"); },
  };
  // Pre-populate buffer link after instantiation.
  return new Proxy({}, {
    get(_t, ns) {
      if (ns === "wasi_snapshot_preview1" || ns === "wasi_unstable") return wasi;
      if (ns === "env") return env;
      return {};
    },
  });
}

// Conditional file-system loader. Only used in node tests / runtime.
export async function readWasmFromPath(path) {
  const fs = await import("node:fs/promises");
  return fs.readFile(path);
}
