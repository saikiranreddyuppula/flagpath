# flagstone (Python SDK)

Python SDK for [Flagstone](../../) feature flags. Loads the canonical
evaluator (`core.wasm`) via `wasmtime` and evaluates locally.

## Install

```bash
pip install flagstone
```

## Usage

```python
from flagstone import Client

client = Client(
    api_key="flg_sk_...",
    base_url="http://localhost:8080",
    wasm_path="./core.wasm",
)
client.start()
on = client.bool_variation("checkout-v2", {"userId": "u_42"}, default=False)
print(on)

# Inspect the structured reason — same shape across every Flagstone SDK and
# the server-side /sdk/v1/evaluate endpoint.
detail = client.evaluate("checkout-v2", {"userId": "u_42"})
print(detail.reason.kind, detail.reason.rule_id)
# => "TARGETING_MATCH" "r1"
#    or "FALLTHROUGH" / "DISABLED" / "PREREQUISITE_FAILED" / "ERROR"

client.stop()
```

## OpenFeature

```python
from openfeature import api as openfeature_api
from flagstone import Client
from flagstone.openfeature import FlagstoneProvider

client = Client(api_key="flg_sk_...", wasm_path="./core.wasm")
openfeature_api.set_provider(FlagstoneProvider(client))
```

If `openfeature-sdk` is not installed, `FlagstoneProvider` falls back to a
duck-typed implementation with the same method surface.

## Tests

```bash
python -m pytest -q
```

The eval test skips when `sdks/core-go/dist/core.wasm` is missing.
