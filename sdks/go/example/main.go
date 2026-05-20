// Minimal happy-path demo of the Flagstone Go SDK.
//
// Run with:
//
//	go run .
//
// Spins up an in-process httptest server that returns a fixed ruleset, points
// a Client at it, and evaluates two flags. No external network required.
package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"

	flagstone "github.com/flagstone-dev/flagstone/sdks/go"
)

const sampleConfig = `{
  "etag": "etag-demo",
  "flags": [
    {
      "key": "my-flag",
      "kind": "bool",
      "variants": {"on": true, "off": false},
      "default_variant": "off",
      "client_visible": true,
      "state": {
        "enabled": true,
        "rules": [
          {"id":"r1","conditions":[{"attribute":"plan","op":"in","values":["pro"]}],"rollout":{"variant":"on"}}
        ]
      }
    },
    {
      "key": "homepage-banner",
      "kind": "string",
      "variants": {"control": "Welcome", "treatment": "Hello!"},
      "default_variant": "control",
      "client_visible": true,
      "state": {
        "enabled": true,
        "rules": [
          {"id":"r1","conditions":[],"rollout":{"weights":{"control":50,"treatment":50},"bucketBy":"userId"}}
        ]
      }
    }
  ],
  "segments": []
}`

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/sdk/v1/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("ETag", "etag-demo")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(sampleConfig))
	})
	mux.HandleFunc("/api/v1/sdk/v1/events", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(204)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	client := flagstone.NewClient(flagstone.Options{
		APIKey:  "flg_sk_demo",
		BaseURL: srv.URL,
	})
	if err := client.Start(context.Background()); err != nil {
		panic(err)
	}
	defer client.Stop(context.Background())

	on := client.BoolVariation("my-flag", flagstone.EvalContext{"plan": "pro"}, false)
	fmt.Println("my-flag (plan=pro):", on)

	off := client.BoolVariation("my-flag", flagstone.EvalContext{"plan": "free"}, false)
	fmt.Println("my-flag (plan=free):", off)

	banner := client.StringVariation("homepage-banner", flagstone.EvalContext{"userId": "u_42"}, "Hi")
	fmt.Println("homepage-banner (u_42):", banner)

	// Inspect the structured reason: kind is "TARGETING_MATCH" /
	// "FALLTHROUGH" / "DISABLED" / "ARCHIVED" / "PREREQUISITE_FAILED" /
	// "ERROR". When kind == TARGETING_MATCH, RuleID names the matched rule.
	full := client.Evaluate("my-flag", flagstone.EvalContext{"plan": "pro"})
	fmt.Printf("my-flag detail: variant=%s reason.kind=%s reason.rule_id=%s\n",
		full.Variant, full.Reason.Kind, full.Reason.RuleID)
}
