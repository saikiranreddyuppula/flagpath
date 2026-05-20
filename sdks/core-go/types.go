// Package core implements the canonical Flagstone flag evaluation algorithm.
//
// This package is the single source of truth for evaluation. It is consumed by:
//   - The native Go SDK in sdks/go/
//   - All non-Go SDKs (browser JS, Python, Java, Rust) via the WASM build in cmd/wasm/
//   - The Rust backend at runtime via wasmtime (server-side evaluation endpoint)
package core

import (
	"encoding/json"
)

// FlagKind enumerates the supported flag value kinds.
type FlagKind string

const (
	KindBool   FlagKind = "bool"
	KindString FlagKind = "string"
	KindNumber FlagKind = "number"
	KindJSON   FlagKind = "json"
)

// Flag is the project-scoped, env-agnostic flag definition.
type Flag struct {
	Key            string                     `json:"key"`
	Kind           FlagKind                   `json:"kind"`
	Variants       map[string]json.RawMessage `json:"variants"`
	DefaultVariant string                     `json:"default_variant"`
	ClientVisible  bool                       `json:"client_visible"`
	Prerequisites  []Prerequisite             `json:"prerequisites,omitempty"`
	Archived       bool                       `json:"archived,omitempty"`
	Version        int                        `json:"version,omitempty"`
	State          *FlagState                 `json:"state,omitempty"`
}

// Prerequisite is a flag-level dependency.
type Prerequisite struct {
	FlagKey string `json:"flag_key"`
	Variant string `json:"variant"`
}

// FlagState is the per-environment state for a flag.
type FlagState struct {
	Enabled                bool    `json:"enabled"`
	DefaultVariantOverride *string `json:"default_variant_override,omitempty"`
	Rules                  []Rule  `json:"rules,omitempty"`
}

// Rule is one ordered targeting entry.
type Rule struct {
	ID          string      `json:"id"`
	Description string      `json:"description,omitempty"`
	Conditions  []Condition `json:"conditions"`
	Rollout     Rollout     `json:"rollout"`
}

// Condition is one predicate inside a Rule (or a Segment).
type Condition struct {
	Attribute string   `json:"attribute"`
	Op        string   `json:"op"`
	Values    []string `json:"values"`
}

// Rollout is either a single-variant assignment or a weighted distribution.
//
// Encoding shapes accepted by JSON:
//
//	{"variant":"on"}
//	{"weights":{"on":50,"off":50},"bucketBy":"userId"}
type Rollout struct {
	Variant  string         `json:"variant,omitempty"`
	Weights  map[string]int `json:"weights,omitempty"`
	BucketBy string         `json:"bucketBy,omitempty"`
}

// Kind is "single" (Variant set) or "weighted" (Weights set).
func (r Rollout) Kind() string {
	if len(r.Weights) > 0 {
		return "weighted"
	}
	return "single"
}

// Segment is a reusable named conditions group.
type Segment struct {
	Key        string      `json:"key"`
	Conditions []Condition `json:"conditions"`
	Version    int         `json:"version,omitempty"`
}

// Ruleset is the entire evaluable payload for one environment, as returned by
// /api/v1/sdk/v1/config and consumed by the evaluator.
type Ruleset struct {
	ETag        string                 `json:"etag,omitempty"`
	GeneratedAt string                 `json:"generated_at,omitempty"`
	Environment map[string]interface{} `json:"environment,omitempty"`
	Project     map[string]interface{} `json:"project,omitempty"`
	Flags       []Flag                 `json:"flags"`
	Segments    []Segment              `json:"segments"`

	flagIndex    map[string]*Flag
	segmentIndex map[string]*Segment
}

// Index builds (or rebuilds) the lookup maps. Cheap to call after Unmarshal.
func (rs *Ruleset) Index() {
	rs.flagIndex = make(map[string]*Flag, len(rs.Flags))
	for i := range rs.Flags {
		rs.flagIndex[rs.Flags[i].Key] = &rs.Flags[i]
	}
	rs.segmentIndex = make(map[string]*Segment, len(rs.Segments))
	for i := range rs.Segments {
		rs.segmentIndex[rs.Segments[i].Key] = &rs.Segments[i]
	}
}

// Flag returns the flag with the given key, or nil if absent.
func (rs *Ruleset) Flag(key string) *Flag {
	if rs.flagIndex == nil {
		rs.Index()
	}
	return rs.flagIndex[key]
}

// Segment returns the segment with the given key, or nil if absent.
func (rs *Ruleset) Segment(key string) *Segment {
	if rs.segmentIndex == nil {
		rs.Index()
	}
	return rs.segmentIndex[key]
}

// EvalContext is the user-supplied attribute bag.
//
// Keys are attribute names referenced by Condition.Attribute. Values are
// arbitrary; the evaluator coerces to string for set/equality/regex/contains
// ops and to float64 for numeric comparison ops.
type EvalContext map[string]interface{}

// Reason kinds (uppercase for stability across language SDKs). These match the
// vocabulary documented in API.md §12.2 and the Rust backend evaluator. The
// pair (TARGETING_MATCH, FALLTHROUGH) replaced the older (RULE_MATCH, DEFAULT)
// pair to align with the LaunchDarkly-canonical OpenFeature reason names.
const (
	ReasonTargetingMatch     = "TARGETING_MATCH"
	ReasonFallthrough        = "FALLTHROUGH"
	ReasonFlagNotFound       = "FLAG_NOT_FOUND"
	ReasonArchived           = "ARCHIVED"
	ReasonDisabled           = "DISABLED"
	ReasonPrerequisiteFailed = "PREREQUISITE_FAILED"
	ReasonPrerequisiteCycle  = "PREREQUISITE_CYCLE"
	ReasonError              = "ERROR"
)

// Reason is the structured evaluation reason returned alongside every result.
// The wire shape matches the Rust backend evaluator (see backend/src/evaluator
// /types.rs) so that consumers see identical JSON whether they use a WASM
// build of this evaluator or call /sdk/v1/evaluate server-side.
type Reason struct {
	Kind                string `json:"kind"`
	RuleID              string `json:"rule_id,omitempty"`
	PrerequisiteFlag    string `json:"prerequisite_flag,omitempty"`
	PrerequisiteVariant string `json:"prerequisite_variant,omitempty"`
	ErrorCode           string `json:"error_code,omitempty"`
}

// ReasonOf returns a bare-kind Reason (no rule id, no error code).
func ReasonOf(kind string) Reason { return Reason{Kind: kind} }

// ReasonRule returns a TARGETING_MATCH reason carrying the matched rule id.
func ReasonRule(ruleID string) Reason {
	return Reason{Kind: ReasonTargetingMatch, RuleID: ruleID}
}

// ReasonPrereq returns a PREREQUISITE_FAILED reason carrying the prerequisite.
func ReasonPrereq(flag, variant string) Reason {
	return Reason{Kind: ReasonPrerequisiteFailed, PrerequisiteFlag: flag, PrerequisiteVariant: variant}
}

// ReasonErrorCode returns an ERROR reason carrying the given code.
func ReasonErrorCode(code string) Reason { return Reason{Kind: ReasonError, ErrorCode: code} }

// EvalResult is the output of Evaluate.
//
// Reason is a structured object: { kind, rule_id?, prerequisite_flag?,
// prerequisite_variant?, error_code? }. Hosts decode the JSON object and
// inspect Reason.Kind directly.
type EvalResult struct {
	FlagKey string          `json:"flag_key,omitempty"`
	Variant string          `json:"variant"`
	Value   json.RawMessage `json:"value,omitempty"`
	Reason  Reason          `json:"reason"`
	Version int             `json:"flag_version,omitempty"`
}
