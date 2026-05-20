# `core.wasm` host calling convention

`make wasm` produces `dist/core.wasm`. Two artifact shapes are possible
depending on what was available on the build host.

| Build path | Toolchain | Module ABI | Hosts that load it |
|---|---|---|---|
| `wasm-tinygo` (preferred) | TinyGo `target=wasi` | WASI exports + linear-memory pointers | wasmtime, wasmer, wasm3 — Python (`wasmtime-py`), Java (`wasmtime-java`), Rust (`wasmtime` crate), and the Rust backend `/sdk/v1/evaluate` endpoint |
| `wasm-go` (fallback) | `GOOS=js GOARCH=wasm` | `syscall/js` global function injection | Browsers, Node ≥ 16, Deno (the JS SDK in `sdks/js/`) |

If TinyGo is not installed on the build host, the Makefile falls back to the
JS/WASM target and prints a warning. Non-Go SDKs that require WASI need a
proper TinyGo build.

The `cmd/wasm/main_*.go` source uses build tags so each toolchain compiles
exactly the calling-convention file appropriate to it.

---

## TinyGo / WASI ABI (`make wasm-tinygo`)

The module exports three functions:

```
alloc(size: u32) -> ptr: u32
dealloc(ptr: u32, size: u32)
evaluate_call(input_ptr: u32, input_len: u32) -> packed_u64
    high 32 bits = output ptr in linear memory
    low  32 bits = output length in bytes
```

### Calling sequence

```
1. host serializes the request as one JSON object:
   { "ruleset": {...}, "flagKey": "<key>", "context": {...} }

2. host calls `alloc(input_len)` → `input_ptr`

3. host writes the JSON bytes into `module.memory` at `[input_ptr, input_ptr+input_len)`

4. host calls `evaluate_call(input_ptr, input_len)` → `packed`
     output_ptr = packed >> 32
     output_len = packed & 0xFFFFFFFF

5. host reads `output_len` bytes from `module.memory` at `output_ptr`
   and JSON-decodes them into the EvalResult shape (see types.go)

6. host calls `dealloc(input_ptr, input_len)` and `dealloc(output_ptr, output_len)`
```

### Output shape

JSON matching `core.EvalResult`. `reason` is a structured object whose shape
matches the Rust backend evaluator (`/sdk/v1/evaluate`) exactly so consumers
see identical JSON regardless of which evaluator served the call.

```json
{
  "flag_key": "checkout-v2",
  "variant": "on",
  "value": true,
  "reason": { "kind": "TARGETING_MATCH", "rule_id": "r1" },
  "flag_version": 17
}
```

`reason.kind` is one of:
`TARGETING_MATCH`, `FALLTHROUGH`, `DISABLED`, `ARCHIVED`,
`PREREQUISITE_FAILED`, `PREREQUISITE_CYCLE`, `ERROR`. Optional fields:

- `rule_id` — present when `kind == "TARGETING_MATCH"`.
- `prerequisite_flag` / `prerequisite_variant` — present when `kind == "PREREQUISITE_FAILED"`.
- `error_code` — present when `kind == "ERROR"` (e.g. `FLAG_NOT_FOUND`,
  `TYPE_MISMATCH`, `INVALID_CONTEXT`, `PARSE_ERROR`, `INVALID_ARGS`).

### Memory ownership

Hosts own the lifetime of every pointer they receive. The module pins
`alloc`-returned slices in a Go-side map keyed by pointer; `dealloc` unpins
them. Failing to `dealloc` is a leak, not a crash.

---

## Go js/wasm ABI (`make wasm-go`, fallback)

The module installs one global function on `globalThis`:

```js
globalThis.flagstoneEvaluate(rulesetJson: string, flagKey: string, contextJson: string) -> string
```

Three string arguments: the ruleset JSON, the flag key, and the context JSON.
Returns one JSON string matching `EvalResult`.

### Loading

```js
import "./wasm_exec.js";              // ships with Go; copy from $(go env GOROOT)/misc/wasm/wasm_exec.js
const go = new Go();
const result = await WebAssembly.instantiateStreaming(fetch("/core.wasm"), go.importObject);
go.run(result.instance);              // installs `flagstoneEvaluate`

const out = JSON.parse(globalThis.flagstoneEvaluate(rulesetJson, "checkout-v2", '{"userId":"u_42"}'));
// out = { flag_key, variant, value, reason, flag_version }
```

`go.run` returns a never-resolving promise (the wasm module sits in a select).
That's normal — the function is callable as soon as `go.run` has been kicked
off.

---

## Shipped artifact size

The current build is `GOOS=js GOARCH=wasm` (TinyGo unavailable on the build
host). The artifact sits in `dist/core.wasm` after `make wasm` and is
~3.3 MiB. Replacing with TinyGo will shrink the file by roughly 10× and
switch the ABI to WASI as documented above.

### Fallback path (when TinyGo is missing)

`make wasm` detects the absence of TinyGo, prints a warning, and falls back
to `GOOS=js GOARCH=wasm`. The resulting module is loadable by the JS SDK only
— Python/Java/Rust hosts that need WASI must install TinyGo and rerun
`make wasm`. This fallback is sufficient for the JS SDK's tests and the
browser-loaded build.
