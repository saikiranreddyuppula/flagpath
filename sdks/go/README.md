# Flagstone Go SDK

The native Go SDK for [Flagstone](../../README.md). Wraps the canonical Go
evaluator from `sdks/core-go/` so evaluation is in-process and zero-RTT.

## Install

```bash
go get github.com/flagstone-dev/flagstone/sdks/go
```

## Quick start

```go
import (
    "context"

    flagstone "github.com/flagstone-dev/flagstone/sdks/go"
)

client := flagstone.NewClient(flagstone.Options{
    APIKey:  "flg_sk_...",
    BaseURL: "https://flagstone.example.com",
})
if err := client.Start(context.Background()); err != nil {
    panic(err)
}
defer client.Stop(context.Background())

on := client.BoolVariation("checkout-v2", flagstone.EvalContext{
    "userId": "u_42",
    "plan":   "enterprise",
}, false)
```

The client polls `/api/v1/sdk/v1/config` every `PollIntervalSeconds` (default
`30`) using `If-None-Match` so unchanged rulesets cost a single 304. Flag
evaluation is fully in-process — no per-call network.

## Methods

| Method | Returns |
|---|---|
| `BoolVariation(key, ctx, default)` | `bool` |
| `StringVariation(key, ctx, default)` | `string` |
| `NumberVariation(key, ctx, default)` | `float64` |
| `JSONVariation(key, ctx, default)` | `json.RawMessage` |
| `Evaluate(key, ctx)` | full `EvalResult{Variant, Value, Reason}` |

`EvalContext` is `map[string]interface{}`. Any keys you put in are visible to
rule conditions.

`Reason` is a structured object with the same shape every Flagstone SDK and
the server-side `/sdk/v1/evaluate` endpoint return:

```go
type Reason struct {
    Kind                string // TARGETING_MATCH | FALLTHROUGH | DISABLED | ARCHIVED | PREREQUISITE_FAILED | PREREQUISITE_CYCLE | ERROR
    RuleID              string // present when Kind == TARGETING_MATCH
    PrerequisiteFlag    string // present when Kind == PREREQUISITE_FAILED
    PrerequisiteVariant string // present when Kind == PREREQUISITE_FAILED
    ErrorCode           string // present when Kind == ERROR (e.g. FLAG_NOT_FOUND, TYPE_MISMATCH)
}

res := client.Evaluate("checkout-v2", ctx)
fmt.Println(res.Reason.Kind, res.Reason.RuleID)
```

## OpenFeature

```go
import "github.com/open-feature/go-sdk/openfeature"

openfeature.SetProvider(flagstone.NewOpenFeatureProvider(client))
```

The provider implements the OpenFeature `FeatureProvider` interface
structurally. The SDK itself does not import `openfeature-go` — bring your
own.

## Demo

```bash
cd example
go run .
```

The demo spins up an in-process `httptest` server with a fixed ruleset and
evaluates two flags — no external Flagstone instance required.
