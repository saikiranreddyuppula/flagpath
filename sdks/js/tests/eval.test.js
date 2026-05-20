import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WasmEvaluator } from "../src/eval.js";

const here = dirname(fileURLToPath(import.meta.url));
const wasmPath = resolve(here, "../../core-go/dist/core.wasm");
const wasmAvailable = existsSync(wasmPath);

// Sniff the import section quickly: a Go js/wasm build imports the "gojs"
// module, while a TinyGo WASI build imports "wasi_snapshot_preview1". The JS
// host in src/eval.js only knows how to drive the WASI ABI; the gojs build
// would need wasm_exec.js glue.
function sniffAbi(bytes) {
  const view = new Uint8Array(bytes);
  const dec = new TextDecoder();
  // Just scan the first 4KB of the binary for known module-name strings.
  const prefix = dec.decode(view.subarray(0, Math.min(view.length, 8192)));
  if (prefix.includes("gojs")) return "gojs";
  if (prefix.includes("wasi_snapshot_preview1")) return "wasi";
  return "unknown";
}

describe("WasmEvaluator", () => {
  if (!wasmAvailable) {
    it("skips because core.wasm is missing - run `make -C sdks/core-go wasm`", () => {
      expect(true).toBe(true);
    });
    return;
  }

  const bytes = readFileSync(wasmPath);
  const abi = sniffAbi(bytes);

  if (abi !== "wasi") {
    it(`skips because core.wasm uses the ${abi} ABI; install TinyGo and rerun \`make -C sdks/core-go wasm\``, () => {
      expect(true).toBe(true);
    });
    return;
  }

  it("evaluates a simple boolean flag", async () => {
    const ev = new WasmEvaluator();
    await ev.loadFromBuffer(bytes);
    const ruleset = {
      flags: [
        {
          key: "demo",
          kind: "bool",
          variants: { on: true, off: false },
          default_variant: "off",
          state: { enabled: true, rules: [] },
        },
      ],
      segments: [],
    };
    const r = ev.evaluate(ruleset, "demo", { userId: "u1" });
    expect(r).toBeDefined();
    expect(typeof r.variant).toBe("string");
  });
});
