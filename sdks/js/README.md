# @flagstone/sdk

JavaScript SDK for [Flagstone](../../) feature flags. Works in browsers (via
`fetch` + `WebAssembly.instantiate`) and in Node.js (via `node:fs`).

## Install

```bash
pnpm add @flagstone/sdk
```

## Node usage

```js
import { Client } from "@flagstone/sdk/node";

const client = new Client({
  apiKey: "flg_sk_...",
  baseUrl: "http://localhost:8080",
  wasmPath: "./node_modules/@flagstone/sdk/dist/core.wasm",
});

await client.start();
const flag = client.bool_variation("checkout-v2", { userId: "u_42" }, false);
console.log(flag);

// Inspect the structured reason — same shape across every Flagstone SDK
// and the server-side /sdk/v1/evaluate endpoint.
const detail = client.evaluate("checkout-v2", { userId: "u_42" });
console.log(detail.reason.kind, detail.reason.rule_id);
// => "TARGETING_MATCH" "r1"
//    or "FALLTHROUGH" / "DISABLED" / "PREREQUISITE_FAILED" / "ERROR"

await client.stop();
```

## Browser usage

```js
import { Client } from "@flagstone/sdk/browser";

const client = new Client({
  apiKey: "flg_ck_...",
  baseUrl: "https://flags.example.com",
  wasmUrl: "/core.wasm",
});

await client.start();
const v = client.string_variation("homepage-banner", { userId: "u1" }, "control");
```

## OpenFeature

```js
import { OpenFeature } from "@openfeature/server-sdk";
import { Client, FlagstoneProvider } from "@flagstone/sdk";

const client = new Client({ apiKey: "flg_sk_...", wasmPath: "./core.wasm" });
await OpenFeature.setProviderAndWait(new FlagstoneProvider(client));
```

The provider class is duck-typed against the OpenFeature `FeatureProvider`
interface, so `@openfeature/server-sdk` is an optional peer dep.

## Tests

```bash
pnpm install
pnpm test
```

Tests skip with a friendly message if `sdks/core-go/dist/core.wasm` has not been
built yet (`make -C sdks/core-go wasm`).
