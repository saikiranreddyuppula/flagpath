package flagpath

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	core "github.com/saikiranreddyuppula/flagpath/sdks/core-go"
)

const sampleConfig = `{
  "etag": "etag-1",
  "flags": [
    {
      "key": "checkout-v2",
      "kind": "bool",
      "variants": {"on": true, "off": false},
      "default_variant": "off",
      "client_visible": true,
      "state": {
        "enabled": true,
        "rules": [
          {
            "id": "r1",
            "conditions": [{"attribute":"plan","op":"in","values":["pro"]}],
            "rollout": {"variant":"on"}
          }
        ]
      }
    },
    {
      "key": "homepage",
      "kind": "string",
      "variants": {"control": "Welcome", "treatment": "Hello!"},
      "default_variant": "control",
      "client_visible": true,
      "state": {
        "enabled": true,
        "rules": [
          {"id":"r1","conditions":[],"rollout":{"variant":"treatment"}}
        ]
      }
    }
  ],
  "segments": []
}`

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/sdk/v1/config", func(w http.ResponseWriter, r *http.Request) {
		auth := r.Header.Get("Authorization")
		if len(auth) < 11 || auth[:11] != "Bearer flg_" {
			http.Error(w, `{"error":"unauthenticated"}`, 401)
			return
		}
		if r.Header.Get("If-None-Match") == `"etag-1"` || r.Header.Get("If-None-Match") == "etag-1" {
			w.WriteHeader(304)
			return
		}
		w.Header().Set("ETag", "etag-1")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(sampleConfig))
	})
	mux.HandleFunc("/api/v1/sdk/v1/events", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(204)
	})
	return httptest.NewServer(mux)
}

func TestClientHappyPath(t *testing.T) {
	srv := newTestServer(t)
	defer srv.Close()

	c := NewClient(Options{
		APIKey:              "flg_sk_test",
		BaseURL:             srv.URL,
		PollIntervalSeconds: 30,
	})
	if err := c.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer c.Stop(context.Background())

	if !c.BoolVariation("checkout-v2", EvalContext{"plan": "pro"}, false) {
		t.Errorf("expected on for plan=pro")
	}
	if c.BoolVariation("checkout-v2", EvalContext{"plan": "free"}, true) {
		t.Errorf("expected off for plan=free, got on")
	}
	if got := c.StringVariation("homepage", EvalContext{}, "default"); got != "Hello!" {
		t.Errorf("expected Hello!, got %q", got)
	}
	if got := c.StringVariation("missing-flag", EvalContext{}, "fallback"); got != "fallback" {
		t.Errorf("expected fallback for missing flag, got %q", got)
	}
}

func TestClientETagShortCircuit(t *testing.T) {
	srv := newTestServer(t)
	defer srv.Close()

	c := NewClient(Options{APIKey: "flg_sk_test", BaseURL: srv.URL})
	if err := c.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer c.Stop(context.Background())

	// Trigger a manual second fetch — should be a 304 path with no error and
	// ruleset preserved.
	if err := c.fetchOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if rs := c.ruleset.Load(); rs == nil || rs.Flag("checkout-v2") == nil {
		t.Fatal("ruleset cleared on 304")
	}
}

func TestClientEvaluateFullResult(t *testing.T) {
	srv := newTestServer(t)
	defer srv.Close()

	c := NewClient(Options{APIKey: "flg_sk_test", BaseURL: srv.URL})
	if err := c.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer c.Stop(context.Background())

	// Targeted match → TARGETING_MATCH with the rule id surfaced.
	res := c.Evaluate("checkout-v2", EvalContext{"plan": "pro"})
	if res.Reason.Kind != core.ReasonTargetingMatch {
		t.Errorf("got reason kind %q, want TARGETING_MATCH", res.Reason.Kind)
	}
	if res.Reason.RuleID != "r1" {
		t.Errorf("got rule id %q, want r1", res.Reason.RuleID)
	}

	// Rule fails to match → FALLTHROUGH with the flag's default variant.
	miss := c.Evaluate("checkout-v2", EvalContext{"plan": "free"})
	if miss.Reason.Kind != core.ReasonFallthrough {
		t.Errorf("got reason kind %q, want FALLTHROUGH", miss.Reason.Kind)
	}
	if miss.Reason.RuleID != "" {
		t.Errorf("FALLTHROUGH must not carry a rule id, got %q", miss.Reason.RuleID)
	}

	// Wire shape: when the result is JSON-marshalled, reason serializes as the
	// canonical structured object — the same shape the Rust backend emits.
	out, err := json.Marshal(res)
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]interface{}
	if err := json.Unmarshal(out, &raw); err != nil {
		t.Fatal(err)
	}
	rsn, ok := raw["reason"].(map[string]interface{})
	if !ok {
		t.Fatalf("reason should serialize as object, got %T", raw["reason"])
	}
	if rsn["kind"] != "TARGETING_MATCH" || rsn["rule_id"] != "r1" {
		t.Fatalf("unexpected reason shape: %+v", rsn)
	}
}

func TestStartFailsWithoutAPIKey(t *testing.T) {
	c := NewClient(Options{BaseURL: "http://x"})
	if err := c.Start(context.Background()); err == nil {
		t.Fatal("expected error")
	}
}

func TestOpenFeatureProvider(t *testing.T) {
	srv := newTestServer(t)
	defer srv.Close()
	c := NewClient(Options{APIKey: "flg_sk_test", BaseURL: srv.URL})
	if err := c.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer c.Stop(context.Background())

	p := NewOpenFeatureProvider(c)
	if p.Metadata().Name != "flagpath" {
		t.Fatal("provider metadata name wrong")
	}
	det := p.BooleanEvaluation("checkout-v2", false, EvalContext{"plan": "pro"})
	if v, ok := det.Value.(bool); !ok || !v {
		t.Errorf("openfeature bool eval: %+v", det)
	}
	det2 := p.StringEvaluation("homepage", "default", EvalContext{})
	if v, ok := det2.Value.(string); !ok || v != "Hello!" {
		t.Errorf("openfeature string eval: %+v", det2)
	}
	det3 := p.BooleanEvaluation("missing", false, EvalContext{})
	if det3.ErrorCode != "FLAG_NOT_FOUND" {
		t.Errorf("openfeature missing: %+v", det3)
	}
}

func TestRulesetInjection(t *testing.T) {
	// SetRulesetForTesting lets callers bypass the server entirely (handy for
	// embedded fallback rulesets and unit tests of business logic).
	c := NewClient(Options{APIKey: "x", BaseURL: "http://nowhere"})

	var rs core.Ruleset
	if err := json.Unmarshal([]byte(sampleConfig), &rs); err != nil {
		t.Fatal(err)
	}
	c.SetRulesetForTesting(&rs)

	if !c.BoolVariation("checkout-v2", EvalContext{"plan": "pro"}, false) {
		t.Error("expected on")
	}
}
