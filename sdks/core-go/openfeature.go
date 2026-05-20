package core

import "encoding/json"

// OpenFeatureProvider is a duck-typed adapter that mirrors the surface of the
// OpenFeature provider interface without taking a hard dependency on the
// openfeature-go module at this layer. Consumers wire it up themselves; the
// shape is stable and the method names match OpenFeature exactly.
//
// The native Go SDK in sdks/go/openfeature_provider.go uses this type
// internally and is the sanctioned way for application code to consume
// Flagstone via OpenFeature.
type OpenFeatureProvider struct {
	ruleset *Ruleset
}

// NewOpenFeatureProvider returns a provider over a static, in-memory ruleset.
// Live SDKs should prefer the higher-level client in sdks/go/.
func NewOpenFeatureProvider(rs *Ruleset) *OpenFeatureProvider {
	if rs != nil {
		rs.Index()
	}
	return &OpenFeatureProvider{ruleset: rs}
}

// Metadata returns the provider name as exposed to OpenFeature instrumentation.
func (p *OpenFeatureProvider) Metadata() ProviderMetadata {
	return ProviderMetadata{Name: "flagstone"}
}

// ProviderMetadata mirrors openfeature.Metadata.
type ProviderMetadata struct {
	Name string
}

// EvaluationDetails mirrors openfeature.EvaluationDetails. Reason carries the
// reason kind (e.g. "TARGETING_MATCH", "FALLTHROUGH") to align with the
// OpenFeature spec, which expects a string reason. Callers needing the full
// structured reason should consume EvalResult directly.
type EvaluationDetails struct {
	FlagKey      string
	Variant      string
	Value        interface{}
	Reason       string
	ErrorCode    string
	ErrorMessage string
}

func notFound(res EvalResult) bool {
	return res.Reason.Kind == ReasonError && res.Reason.ErrorCode == ReasonFlagNotFound
}

// BooleanEvaluation evaluates a bool flag.
func (p *OpenFeatureProvider) BooleanEvaluation(flagKey string, defaultValue bool, evalCtx EvalContext) EvaluationDetails {
	res := Evaluate(p.ruleset, flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFound(res) || res.Variant == "" {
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

// StringEvaluation evaluates a string flag.
func (p *OpenFeatureProvider) StringEvaluation(flagKey string, defaultValue string, evalCtx EvalContext) EvaluationDetails {
	res := Evaluate(p.ruleset, flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFound(res) || res.Variant == "" {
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

// NumberEvaluation evaluates a number flag.
func (p *OpenFeatureProvider) NumberEvaluation(flagKey string, defaultValue float64, evalCtx EvalContext) EvaluationDetails {
	res := Evaluate(p.ruleset, flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFound(res) || res.Variant == "" {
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

// ObjectEvaluation evaluates a JSON flag.
func (p *OpenFeatureProvider) ObjectEvaluation(flagKey string, defaultValue interface{}, evalCtx EvalContext) EvaluationDetails {
	res := Evaluate(p.ruleset, flagKey, evalCtx)
	out := EvaluationDetails{FlagKey: flagKey, Variant: res.Variant, Reason: res.Reason.Kind, Value: defaultValue}
	if notFound(res) || res.Variant == "" {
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
