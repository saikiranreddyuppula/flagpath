package core

import (
	"encoding/json"
	"fmt"
	"testing"
)

// helpers --------------------------------------------------------------------

func mustJSON(v interface{}) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

func strPtr(s string) *string { return &s }

func boolFlag(key string, enabled bool) Flag {
	return Flag{
		Key:            key,
		Kind:           KindBool,
		Variants:       map[string]json.RawMessage{"on": mustJSON(true), "off": mustJSON(false)},
		DefaultVariant: "off",
		ClientVisible:  true,
		State:          &FlagState{Enabled: enabled},
	}
}

func mkRuleset(flags ...Flag) *Ruleset {
	rs := &Ruleset{Flags: flags}
	rs.Index()
	return rs
}

// tests ----------------------------------------------------------------------

func TestSimpleBoolToggleEnabled(t *testing.T) {
	f := boolFlag("checkout-v2", true)
	f.State.Rules = []Rule{{ID: "r1", Conditions: nil, Rollout: Rollout{Variant: "on"}}}
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{"userId": "u1"})
	if res.Variant != "on" || res.Reason.Kind != ReasonTargetingMatch || res.Reason.RuleID != "r1" {
		t.Fatalf("got %+v", res)
	}
}

func TestSimpleBoolToggleDisabled(t *testing.T) {
	f := boolFlag("checkout-v2", false)
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{"userId": "u1"})
	if res.Variant != "off" || res.Reason.Kind != ReasonDisabled {
		t.Fatalf("got %+v", res)
	}
}

func TestDefaultVariantOverride(t *testing.T) {
	f := boolFlag("checkout-v2", false)
	f.State.DefaultVariantOverride = strPtr("on")
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{"userId": "u1"})
	if res.Variant != "on" || res.Reason.Kind != ReasonDisabled {
		t.Fatalf("got %+v", res)
	}
}

func TestFlagNotFound(t *testing.T) {
	rs := mkRuleset()
	res := Evaluate(rs, "missing", EvalContext{})
	if res.Reason.Kind != ReasonError || res.Reason.ErrorCode != ReasonFlagNotFound {
		t.Fatalf("got %+v", res)
	}
}

func TestArchived(t *testing.T) {
	f := boolFlag("checkout-v2", true)
	f.Archived = true
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{})
	if res.Reason.Kind != ReasonArchived || res.Variant != "off" {
		t.Fatalf("got %+v", res)
	}
}

func TestNoRuleMatchEmitsFallthrough(t *testing.T) {
	// Enabled flag whose only rule fails to match → FALLTHROUGH (the new
	// canonical reason that replaced "DEFAULT").
	f := boolFlag("checkout-v2", true)
	f.State.Rules = []Rule{{
		ID:         "r1",
		Conditions: []Condition{{Attribute: "plan", Op: "in", Values: []string{"pro"}}},
		Rollout:    Rollout{Variant: "on"},
	}}
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{"plan": "free"})
	if res.Reason.Kind != ReasonFallthrough || res.Variant != "off" {
		t.Fatalf("got %+v", res)
	}
}

func TestPercentageRolloutDistribution(t *testing.T) {
	f := boolFlag("rollout-50", true)
	f.State.Rules = []Rule{{
		ID:         "r1",
		Conditions: nil,
		Rollout:    Rollout{Weights: map[string]int{"on": 50, "off": 50}, BucketBy: "userId"},
	}}
	rs := mkRuleset(f)

	const total = 10000
	on := 0
	for i := 0; i < total; i++ {
		uid := fmt.Sprintf("user_%d", i)
		res := Evaluate(rs, "rollout-50", EvalContext{"userId": uid})
		if res.Variant == "on" {
			on++
		}
	}
	pct := float64(on) / float64(total) * 100
	// Spec says ~50% +/- 1%. With 10k samples this is statistically tight.
	if pct < 49.0 || pct > 51.0 {
		t.Fatalf("expected ~50%% +/-1%%, got %.2f%% (on=%d/%d)", pct, on, total)
	}
}

func TestPercentageRolloutDeterminism(t *testing.T) {
	f := boolFlag("rollout-50", true)
	f.State.Rules = []Rule{{
		ID:         "r1",
		Conditions: nil,
		Rollout:    Rollout{Weights: map[string]int{"on": 50, "off": 50}, BucketBy: "userId"},
	}}
	rs := mkRuleset(f)
	first := Evaluate(rs, "rollout-50", EvalContext{"userId": "u_42"})
	for i := 0; i < 10; i++ {
		again := Evaluate(rs, "rollout-50", EvalContext{"userId": "u_42"})
		if again.Variant != first.Variant {
			t.Fatalf("non-deterministic: %s != %s", again.Variant, first.Variant)
		}
	}
}

func TestSegmentMatch(t *testing.T) {
	f := boolFlag("checkout-v2", true)
	f.State.Rules = []Rule{{
		ID:         "r1",
		Conditions: []Condition{{Attribute: "segment", Op: "in", Values: []string{"enterprise"}}},
		Rollout:    Rollout{Variant: "on"},
	}}
	rs := &Ruleset{
		Flags: []Flag{f},
		Segments: []Segment{{
			Key: "enterprise",
			Conditions: []Condition{
				{Attribute: "plan", Op: "in", Values: []string{"enterprise", "pro"}},
			},
		}},
	}
	rs.Index()

	hit := Evaluate(rs, "checkout-v2", EvalContext{"plan": "enterprise"})
	if hit.Variant != "on" || hit.Reason.Kind != ReasonTargetingMatch {
		t.Fatalf("segment match should have served on TARGETING_MATCH, got %+v", hit)
	}
	miss := Evaluate(rs, "checkout-v2", EvalContext{"plan": "free"})
	if miss.Reason.Kind != ReasonFallthrough || miss.Variant != "off" {
		t.Fatalf("segment miss should fall through, got %+v", miss)
	}
}

func TestPrerequisiteFail(t *testing.T) {
	a := boolFlag("a", true)
	a.State.Rules = []Rule{{ID: "r1", Rollout: Rollout{Variant: "on"}}}
	a.Prerequisites = []Prerequisite{{FlagKey: "b", Variant: "on"}}

	b := boolFlag("b", false) // disabled, defaults to "off"
	rs := mkRuleset(a, b)

	res := Evaluate(rs, "a", EvalContext{"userId": "u"})
	if res.Reason.Kind != ReasonPrerequisiteFailed || res.Reason.PrerequisiteFlag != "b" || res.Reason.PrerequisiteVariant != "on" {
		t.Fatalf("got %+v", res)
	}
	if res.Variant != "off" {
		t.Fatalf("expected default off when prereq fails, got %+v", res)
	}
}

func TestPrerequisiteSatisfied(t *testing.T) {
	a := boolFlag("a", true)
	a.State.Rules = []Rule{{ID: "r1", Rollout: Rollout{Variant: "on"}}}
	a.Prerequisites = []Prerequisite{{FlagKey: "b", Variant: "on"}}

	b := boolFlag("b", true)
	b.State.Rules = []Rule{{ID: "r1", Rollout: Rollout{Variant: "on"}}}

	rs := mkRuleset(a, b)
	res := Evaluate(rs, "a", EvalContext{"userId": "u"})
	if res.Variant != "on" {
		t.Fatalf("got %+v", res)
	}
}

func TestPrerequisiteCycle(t *testing.T) {
	a := boolFlag("a", true)
	a.Prerequisites = []Prerequisite{{FlagKey: "b", Variant: "on"}}
	a.State.Rules = []Rule{{ID: "r1", Rollout: Rollout{Variant: "on"}}}

	b := boolFlag("b", true)
	b.Prerequisites = []Prerequisite{{FlagKey: "a", Variant: "on"}}
	b.State.Rules = []Rule{{ID: "r1", Rollout: Rollout{Variant: "on"}}}

	rs := mkRuleset(a, b)
	res := Evaluate(rs, "a", EvalContext{"userId": "u"})
	if res.Reason.Kind != ReasonPrerequisiteCycle {
		t.Fatalf("expected cycle reason, got %+v", res)
	}
}

func TestAllOperators(t *testing.T) {
	cases := []struct {
		name string
		cond Condition
		ctx  EvalContext
		want bool
	}{
		{"in/match", Condition{Attribute: "plan", Op: "in", Values: []string{"pro", "enterprise"}}, EvalContext{"plan": "enterprise"}, true},
		{"in/miss", Condition{Attribute: "plan", Op: "in", Values: []string{"pro"}}, EvalContext{"plan": "free"}, false},
		{"notIn/match", Condition{Attribute: "plan", Op: "notIn", Values: []string{"pro"}}, EvalContext{"plan": "free"}, true},
		{"equals", Condition{Attribute: "country", Op: "equals", Values: []string{"US"}}, EvalContext{"country": "US"}, true},
		{"notEquals", Condition{Attribute: "country", Op: "notEquals", Values: []string{"US"}}, EvalContext{"country": "DE"}, true},
		{"contains", Condition{Attribute: "email", Op: "contains", Values: []string{"@acme"}}, EvalContext{"email": "x@acme.com"}, true},
		{"notContains", Condition{Attribute: "email", Op: "notContains", Values: []string{"@acme"}}, EvalContext{"email": "x@other.com"}, true},
		{"startsWith", Condition{Attribute: "email", Op: "startsWith", Values: []string{"vip-"}}, EvalContext{"email": "vip-1@x.com"}, true},
		{"endsWith", Condition{Attribute: "email", Op: "endsWith", Values: []string{"@acme.com"}}, EvalContext{"email": "x@acme.com"}, true},
		{"matches", Condition{Attribute: "email", Op: "matches", Values: []string{`^[a-z]+@acme\.com$`}}, EvalContext{"email": "alice@acme.com"}, true},
		{"matches/no", Condition{Attribute: "email", Op: "matches", Values: []string{`^[a-z]+@acme\.com$`}}, EvalContext{"email": "ALICE@acme.com"}, false},
		{"gt/yes", Condition{Attribute: "age", Op: "gt", Values: []string{"18"}}, EvalContext{"age": 21}, true},
		{"gt/no", Condition{Attribute: "age", Op: "gt", Values: []string{"21"}}, EvalContext{"age": 21}, false},
		{"gte", Condition{Attribute: "age", Op: "gte", Values: []string{"21"}}, EvalContext{"age": 21}, true},
		{"lt", Condition{Attribute: "age", Op: "lt", Values: []string{"21"}}, EvalContext{"age": 18}, true},
		{"lte", Condition{Attribute: "age", Op: "lte", Values: []string{"21"}}, EvalContext{"age": 21}, true},
		{"gt/string-coerce", Condition{Attribute: "age", Op: "gt", Values: []string{"18"}}, EvalContext{"age": "21"}, true},
		{"gt/non-numeric", Condition{Attribute: "age", Op: "gt", Values: []string{"18"}}, EvalContext{"age": "abc"}, false},
		{"missing-attr/in", Condition{Attribute: "x", Op: "in", Values: []string{"y"}}, EvalContext{}, false},
		{"missing-attr/notIn", Condition{Attribute: "x", Op: "notIn", Values: []string{"y"}}, EvalContext{}, true},
	}
	rs := &Ruleset{}
	for _, tc := range cases {
		got := matchCondition(tc.cond, tc.ctx, rs, map[string]bool{})
		if got != tc.want {
			t.Errorf("%s: got %v want %v", tc.name, got, tc.want)
		}
	}
}

func TestInSegmentRecursionCycleSafe(t *testing.T) {
	rs := &Ruleset{
		Segments: []Segment{
			{Key: "a", Conditions: []Condition{{Attribute: "segment", Op: "in", Values: []string{"b"}}}},
			{Key: "b", Conditions: []Condition{{Attribute: "segment", Op: "in", Values: []string{"a"}}}},
		},
	}
	rs.Index()
	got := matchCondition(
		Condition{Attribute: "segment", Op: "in", Values: []string{"a"}},
		EvalContext{}, rs, map[string]bool{},
	)
	if got {
		t.Fatalf("cyclic segment should not match (got %v)", got)
	}
}

func TestJSONUnmarshalAliases(t *testing.T) {
	js := `{"attribute":"plan","op":"is_in","values":["pro","enterprise"]}`
	var c Condition
	if err := json.Unmarshal([]byte(js), &c); err != nil {
		t.Fatal(err)
	}
	if c.Op != "in" {
		t.Fatalf("op alias not normalized: %q", c.Op)
	}
}

func TestJSONUnmarshalNumericValues(t *testing.T) {
	js := `{"attribute":"age","op":"gt","values":[18]}`
	var c Condition
	if err := json.Unmarshal([]byte(js), &c); err != nil {
		t.Fatal(err)
	}
	if len(c.Values) != 1 || c.Values[0] != "18" {
		t.Fatalf("got values=%v", c.Values)
	}
}

func TestEvaluateJSONRoundTrip(t *testing.T) {
	rsJSON := []byte(`{
		"flags": [{
			"key": "checkout-v2",
			"kind": "bool",
			"variants": {"on": true, "off": false},
			"default_variant": "off",
			"client_visible": true,
			"state": {
				"enabled": true,
				"rules": [{
					"id": "r1",
					"conditions": [{"attribute":"plan","op":"in","values":["pro"]}],
					"rollout": {"variant":"on"}
				}]
			}
		}],
		"segments": []
	}`)
	out, err := EvaluateJSON(rsJSON, "checkout-v2", []byte(`{"plan":"pro"}`))
	if err != nil {
		t.Fatal(err)
	}
	var res EvalResult
	if err := json.Unmarshal(out, &res); err != nil {
		t.Fatal(err)
	}
	if res.Variant != "on" || res.Reason.Kind != ReasonTargetingMatch || res.Reason.RuleID != "r1" {
		t.Fatalf("got %+v", res)
	}

	// Wire shape must match the Rust backend evaluator: kind/rule_id object.
	var raw map[string]interface{}
	if err := json.Unmarshal(out, &raw); err != nil {
		t.Fatal(err)
	}
	rsn, ok := raw["reason"].(map[string]interface{})
	if !ok {
		t.Fatalf("reason should serialize as an object, got %T (%v)", raw["reason"], raw["reason"])
	}
	if rsn["kind"] != "TARGETING_MATCH" || rsn["rule_id"] != "r1" {
		t.Fatalf("wire reason mismatch: %+v", rsn)
	}
}

func TestRuleOrderRespected(t *testing.T) {
	f := boolFlag("checkout-v2", true)
	f.State.Rules = []Rule{
		{ID: "r1", Conditions: []Condition{{Attribute: "plan", Op: "in", Values: []string{"pro"}}}, Rollout: Rollout{Variant: "on"}},
		{ID: "r2", Conditions: nil, Rollout: Rollout{Variant: "off"}},
	}
	rs := mkRuleset(f)
	res := Evaluate(rs, "checkout-v2", EvalContext{"plan": "pro"})
	if res.Reason.Kind != ReasonTargetingMatch || res.Reason.RuleID != "r1" {
		t.Fatalf("expected r1 to win, got %+v", res)
	}
	res2 := Evaluate(rs, "checkout-v2", EvalContext{"plan": "free"})
	if res2.Reason.Kind != ReasonTargetingMatch || res2.Reason.RuleID != "r2" {
		t.Fatalf("expected r2 to win, got %+v", res2)
	}
}

func TestWeightedRolloutSplits90_10(t *testing.T) {
	f := boolFlag("rollout-10", true)
	f.State.Rules = []Rule{{
		ID:      "r1",
		Rollout: Rollout{Weights: map[string]int{"on": 10, "off": 90}, BucketBy: "userId"},
	}}
	rs := mkRuleset(f)
	const total = 10000
	on := 0
	for i := 0; i < total; i++ {
		res := Evaluate(rs, "rollout-10", EvalContext{"userId": fmt.Sprintf("u_%d", i)})
		if res.Variant == "on" {
			on++
		}
	}
	pct := float64(on) / float64(total) * 100
	if pct < 9.0 || pct > 11.0 {
		t.Fatalf("expected ~10%%, got %.2f%%", pct)
	}
}
