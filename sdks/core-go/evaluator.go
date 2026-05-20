package core

import (
	"encoding/json"
	"sort"
)

// Evaluate is the canonical entry point. The given ruleset is assumed to be
// scoped to one environment (i.e. each Flag carries a populated State). The
// algorithm matches the pseudocode in CONTEXT.md and SPEC.md, and is mirrored
// byte-for-byte by the Rust backend evaluator.
func Evaluate(rs *Ruleset, flagKey string, ctx EvalContext) EvalResult {
	if rs == nil {
		return EvalResult{FlagKey: flagKey, Reason: ReasonErrorCode("NO_RULESET")}
	}
	return evaluateInternal(rs, flagKey, ctx, map[string]bool{})
}

func evaluateInternal(rs *Ruleset, flagKey string, ctx EvalContext, seen map[string]bool) EvalResult {
	flag := rs.Flag(flagKey)
	if flag == nil {
		return EvalResult{FlagKey: flagKey, Reason: ReasonErrorCode(ReasonFlagNotFound)}
	}

	if flag.Archived {
		variant := flag.DefaultVariant
		return EvalResult{
			FlagKey: flagKey,
			Variant: variant,
			Value:   flag.Variants[variant],
			Reason:  ReasonOf(ReasonArchived),
			Version: flag.Version,
		}
	}

	state := flag.State
	if state == nil {
		variant := flag.DefaultVariant
		return EvalResult{
			FlagKey: flagKey,
			Variant: variant,
			Value:   flag.Variants[variant],
			Reason:  ReasonOf(ReasonDisabled),
			Version: flag.Version,
		}
	}

	if !state.Enabled {
		variant := flag.DefaultVariant
		if state.DefaultVariantOverride != nil && *state.DefaultVariantOverride != "" {
			variant = *state.DefaultVariantOverride
		}
		return EvalResult{
			FlagKey: flagKey,
			Variant: variant,
			Value:   flag.Variants[variant],
			Reason:  ReasonOf(ReasonDisabled),
			Version: flag.Version,
		}
	}

	// Prerequisites — same env, recursive, with cycle detection.
	for _, prereq := range flag.Prerequisites {
		if seen[prereq.FlagKey] {
			return EvalResult{
				FlagKey: flagKey,
				Reason:  ReasonOf(ReasonPrerequisiteCycle),
				Version: flag.Version,
			}
		}
		// Mark THIS flag as seen before recursing (so a cycle back to us is
		// detected). Mark seen at entry to recursion, then rewind.
		nextSeen := map[string]bool{flagKey: true}
		for k, v := range seen {
			nextSeen[k] = v
		}
		sub := evaluateInternal(rs, prereq.FlagKey, ctx, nextSeen)
		if sub.Reason.Kind == ReasonPrerequisiteCycle {
			return EvalResult{
				FlagKey: flagKey,
				Reason:  ReasonOf(ReasonPrerequisiteCycle),
				Version: flag.Version,
			}
		}
		if sub.Variant != prereq.Variant {
			variant := flag.DefaultVariant
			if state.DefaultVariantOverride != nil && *state.DefaultVariantOverride != "" {
				variant = *state.DefaultVariantOverride
			}
			return EvalResult{
				FlagKey: flagKey,
				Variant: variant,
				Value:   flag.Variants[variant],
				Reason:  ReasonPrereq(prereq.FlagKey, prereq.Variant),
				Version: flag.Version,
			}
		}
	}

	// Rules.
	for _, rule := range state.Rules {
		seenSeg := map[string]bool{}
		if !evaluateConditions(rule.Conditions, ctx, rs, seenSeg) {
			continue
		}
		// Match — pick variant per rollout.
		if rule.Rollout.Kind() == "single" {
			variant := rule.Rollout.Variant
			return EvalResult{
				FlagKey: flagKey,
				Variant: variant,
				Value:   flag.Variants[variant],
				Reason:  ReasonRule(rule.ID),
				Version: flag.Version,
			}
		}
		// Weighted rollout.
		bucketBy := rule.Rollout.BucketBy
		if bucketBy == "" {
			bucketBy = "userId"
		}
		bv, _ := ctxString(ctx, bucketBy)
		bucket := Bucket(flagKey, bv)

		// Stable iteration order: sorted by variant key. JSON map order is
		// not guaranteed, but every implementation across languages must
		// agree, so we sort lexicographically. (The Rust backend MUST do
		// the same.)
		keys := make([]string, 0, len(rule.Rollout.Weights))
		for k := range rule.Rollout.Weights {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		cumulative := 0
		for _, variant := range keys {
			cumulative += rule.Rollout.Weights[variant] * 100
			if bucket < cumulative {
				return EvalResult{
					FlagKey: flagKey,
					Variant: variant,
					Value:   flag.Variants[variant],
					Reason:  ReasonRule(rule.ID),
					Version: flag.Version,
				}
			}
		}
		// Weights summed to <100 with a leftover bucket — unusual but
		// possible when a writer left invalid data. Fall through to the
		// default variant logic below.
	}

	// No rule matched → FALLTHROUGH (the flag is enabled but every targeting
	// rule failed; we serve the flag's default variant or its env-scoped
	// override). FALLTHROUGH is the LaunchDarkly-canonical term — see SPEC.md
	// §F-65 / API.md §12.2 reason vocabulary.
	variant := flag.DefaultVariant
	if state.DefaultVariantOverride != nil && *state.DefaultVariantOverride != "" {
		variant = *state.DefaultVariantOverride
	}
	return EvalResult{
		FlagKey: flagKey,
		Variant: variant,
		Value:   flag.Variants[variant],
		Reason:  ReasonOf(ReasonFallthrough),
		Version: flag.Version,
	}
}

// EvaluateJSON is a thin wrapper for hosts that pass JSON bytes.
func EvaluateJSON(rulesetJSON []byte, flagKey string, contextJSON []byte) ([]byte, error) {
	var rs Ruleset
	if err := json.Unmarshal(rulesetJSON, &rs); err != nil {
		return nil, err
	}
	rs.Index()
	var ctx EvalContext
	if len(contextJSON) > 0 {
		if err := json.Unmarshal(contextJSON, &ctx); err != nil {
			return nil, err
		}
	}
	res := Evaluate(&rs, flagKey, ctx)
	return json.Marshal(res)
}
