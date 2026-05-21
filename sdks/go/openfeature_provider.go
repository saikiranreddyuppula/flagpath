package flagpath

import (
	"encoding/json"

	core "github.com/saikiranreddyuppula/flagpath/sdks/core-go"
)

// OpenFeatureProvider wraps a Client into an OpenFeature-style provider.
//
// We intentionally do not import the openfeature-go module here so that the
// SDK has zero external dependencies. The method names and shapes match
// OpenFeature's `FeatureProvider` interface; consumers wire up the dependency
// at the application layer:
//
//	import "github.com/open-feature/go-sdk/openfeature"
//
//	openfeature.SetProvider(flagpath.NewOpenFeatureProvider(client))
//	c := openfeature.NewClient("checkout")
//	on, _ := c.BooleanValue(ctx, "checkout-v2", false, openfeature.NewEvaluationContext("u_42", nil))
//
// As long as our shapes match, type compatibility is structural.
type OpenFeatureProvider struct {
	client *Client
}

// NewOpenFeatureProvider returns a provider over the given Client.
func NewOpenFeatureProvider(client *Client) *OpenFeatureProvider {
	return &OpenFeatureProvider{client: client}
}

// Metadata mirrors openfeature.Metadata.
func (p *OpenFeatureProvider) Metadata() ProviderMetadata {
	return ProviderMetadata{Name: "flagpath"}
}

// ProviderMetadata mirrors openfeature.Metadata.
type ProviderMetadata struct {
	Name string
}

// EvaluationDetails mirrors openfeature.EvaluationDetails (subset). Reason
// is the reason kind string ("TARGETING_MATCH", "FALLTHROUGH", ...) as
// expected by OpenFeature instrumentation. Callers needing the structured
// reason (with rule_id, prerequisite_flag, ...) should call client.Evaluate
// directly.
type EvaluationDetails struct {
	FlagKey      string
	Value        interface{}
	Variant      string
	Reason       string
	ErrorCode    string
	ErrorMessage string
}

func notFoundResult(res EvalResult) bool {
	return res.Reason.Kind == core.ReasonError && res.Reason.ErrorCode == core.ReasonFlagNotFound
}

// BooleanEvaluation matches openfeature.FeatureProvider.BooleanEvaluation.
func (p *OpenFeatureProvider) BooleanEvaluation(flagKey string, defaultValue bool, evalCtx EvalContext) EvaluationDetails {
	res := p.client.Evaluate(flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFoundResult(res) || res.Variant == "" {
		out.ErrorCode = "FLAG_NOT_FOUND"
		return out
	}
	var b bool
	if err := json.Unmarshal(res.Value, &b); err != nil {
		out.ErrorCode = "TYPE_MISMATCH"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Value = b
	return out
}

// StringEvaluation matches openfeature.FeatureProvider.StringEvaluation.
func (p *OpenFeatureProvider) StringEvaluation(flagKey string, defaultValue string, evalCtx EvalContext) EvaluationDetails {
	res := p.client.Evaluate(flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFoundResult(res) || res.Variant == "" {
		out.ErrorCode = "FLAG_NOT_FOUND"
		return out
	}
	var s string
	if err := json.Unmarshal(res.Value, &s); err != nil {
		out.ErrorCode = "TYPE_MISMATCH"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Value = s
	return out
}

// FloatEvaluation matches openfeature.FeatureProvider.FloatEvaluation.
func (p *OpenFeatureProvider) FloatEvaluation(flagKey string, defaultValue float64, evalCtx EvalContext) EvaluationDetails {
	res := p.client.Evaluate(flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFoundResult(res) || res.Variant == "" {
		out.ErrorCode = "FLAG_NOT_FOUND"
		return out
	}
	var n float64
	if err := json.Unmarshal(res.Value, &n); err != nil {
		out.ErrorCode = "TYPE_MISMATCH"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Value = n
	return out
}

// IntEvaluation matches openfeature.FeatureProvider.IntEvaluation.
func (p *OpenFeatureProvider) IntEvaluation(flagKey string, defaultValue int64, evalCtx EvalContext) EvaluationDetails {
	res := p.client.Evaluate(flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFoundResult(res) || res.Variant == "" {
		out.ErrorCode = "FLAG_NOT_FOUND"
		return out
	}
	var n float64
	if err := json.Unmarshal(res.Value, &n); err != nil {
		out.ErrorCode = "TYPE_MISMATCH"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Value = int64(n)
	return out
}

// ObjectEvaluation matches openfeature.FeatureProvider.ObjectEvaluation.
func (p *OpenFeatureProvider) ObjectEvaluation(flagKey string, defaultValue interface{}, evalCtx EvalContext) EvaluationDetails {
	res := p.client.Evaluate(flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFoundResult(res) || res.Variant == "" {
		out.ErrorCode = "FLAG_NOT_FOUND"
		return out
	}
	var v interface{}
	if err := json.Unmarshal(res.Value, &v); err != nil {
		out.ErrorCode = "TYPE_MISMATCH"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Value = v
	return out
}
