package core

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// regexCache memoizes compiled patterns. Failed compiles are stored as nil so
// repeated bad patterns don't reattempt.
var (
	regexMu    sync.RWMutex
	regexCache = map[string]*regexp.Regexp{}
)

func compileRegex(pattern string) *regexp.Regexp {
	regexMu.RLock()
	if rx, ok := regexCache[pattern]; ok {
		regexMu.RUnlock()
		return rx
	}
	regexMu.RUnlock()

	rx, err := regexp.Compile(pattern)
	regexMu.Lock()
	if err != nil {
		regexCache[pattern] = nil
		regexMu.Unlock()
		return nil
	}
	regexCache[pattern] = rx
	regexMu.Unlock()
	return rx
}

// ctxString returns the context attribute coerced to string. Missing → "" and
// ok=false. Existing-but-empty also returns ok=true so callers may distinguish.
func ctxString(ctx EvalContext, attr string) (string, bool) {
	v, ok := ctx[attr]
	if !ok || v == nil {
		return "", false
	}
	switch x := v.(type) {
	case string:
		return x, true
	case bool:
		return strconv.FormatBool(x), true
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64), true
	case int:
		return strconv.Itoa(x), true
	case int64:
		return strconv.FormatInt(x, 10), true
	default:
		return fmt.Sprintf("%v", x), true
	}
}

// ctxFloat returns the context attribute coerced to float64.
func ctxFloat(ctx EvalContext, attr string) (float64, bool) {
	v, ok := ctx[attr]
	if !ok || v == nil {
		return 0, false
	}
	switch x := v.(type) {
	case float64:
		return x, true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case string:
		f, err := strconv.ParseFloat(x, 64)
		if err != nil {
			return 0, false
		}
		return f, true
	default:
		return 0, false
	}
}

func parseFloatStr(s string) (float64, bool) {
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, false
	}
	return f, true
}

// matchCondition evaluates one condition against ctx. Segment lookups recurse
// using seenSegments to break cycles.
func matchCondition(cond Condition, ctx EvalContext, rs *Ruleset, seenSegments map[string]bool) bool {
	// Segment reference is a special case: attribute "segment" + op "in".
	if cond.Attribute == "segment" {
		switch cond.Op {
		case "in", "inSegment":
			for _, segKey := range cond.Values {
				if seenSegments[segKey] {
					continue // cycle: treat as non-matching
				}
				seg := rs.Segment(segKey)
				if seg == nil {
					continue
				}
				seenSegments[segKey] = true
				ok := evaluateConditions(seg.Conditions, ctx, rs, seenSegments)
				delete(seenSegments, segKey)
				if ok {
					return true
				}
			}
			return false
		case "notIn":
			for _, segKey := range cond.Values {
				if seenSegments[segKey] {
					continue
				}
				seg := rs.Segment(segKey)
				if seg == nil {
					continue
				}
				seenSegments[segKey] = true
				ok := evaluateConditions(seg.Conditions, ctx, rs, seenSegments)
				delete(seenSegments, segKey)
				if ok {
					return false
				}
			}
			return true
		}
	}

	// Standard ops.
	switch cond.Op {
	case "in":
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		for _, v := range cond.Values {
			if s == v {
				return true
			}
		}
		return false
	case "notIn":
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return true
		}
		for _, v := range cond.Values {
			if s == v {
				return false
			}
		}
		return true
	case "equals":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		return s == cond.Values[0]
	case "notEquals":
		if len(cond.Values) == 0 {
			return true
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return true
		}
		return s != cond.Values[0]
	case "contains":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		return strings.Contains(s, cond.Values[0])
	case "notContains":
		if len(cond.Values) == 0 {
			return true
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return true
		}
		return !strings.Contains(s, cond.Values[0])
	case "startsWith":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		return strings.HasPrefix(s, cond.Values[0])
	case "endsWith":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		return strings.HasSuffix(s, cond.Values[0])
	case "matches":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		rx := compileRegex(cond.Values[0])
		if rx == nil {
			return false
		}
		return rx.MatchString(s)
	case "gt", "gte", "lt", "lte":
		lhs, lok := ctxFloat(ctx, cond.Attribute)
		if !lok || len(cond.Values) == 0 {
			return false
		}
		rhs, rok := parseFloatStr(cond.Values[0])
		if !rok {
			return false
		}
		switch cond.Op {
		case "gt":
			return lhs > rhs
		case "gte":
			return lhs >= rhs
		case "lt":
			return lhs < rhs
		case "lte":
			return lhs <= rhs
		}
	case "before", "after":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		lhs, lerr := time.Parse(time.RFC3339, s)
		rhs, rerr := time.Parse(time.RFC3339, cond.Values[0])
		if lerr != nil || rerr != nil {
			return false
		}
		if cond.Op == "before" {
			return lhs.Before(rhs)
		}
		return lhs.After(rhs)
	case "semverGt", "semverLt", "semverEq":
		if len(cond.Values) == 0 {
			return false
		}
		s, ok := ctxString(ctx, cond.Attribute)
		if !ok {
			return false
		}
		a, aok := parseSemver(s)
		b, bok := parseSemver(cond.Values[0])
		if !aok || !bok {
			return false
		}
		c := compareSemver(a, b)
		switch cond.Op {
		case "semverGt":
			return c > 0
		case "semverLt":
			return c < 0
		case "semverEq":
			return c == 0
		}
	case "inSegment":
		// Standalone form: attribute is the segment key in this case
		// (some hosts encode it that way). Fall through to the segment branch
		// by re-running with attribute="segment".
		alt := cond
		alt.Attribute = "segment"
		alt.Op = "in"
		return matchCondition(alt, ctx, rs, seenSegments)
	}
	// Unknown op → false (safe default).
	return false
}

// semverParts mirrors the Rust evaluator's structural parser: major/minor/patch
// integers plus a lexicographic pre-release suffix used as a tiebreaker. Build
// metadata after `+` is discarded. Sufficient for flag targeting; not a
// general-purpose semver implementation.
type semverParts struct {
	major, minor, patch uint64
	pre                 string
}

func parseSemver(s string) (semverParts, bool) {
	s = strings.TrimPrefix(s, "v")
	pre := ""
	if i := strings.Index(s, "-"); i >= 0 {
		pre = s[i+1:]
		s = s[:i]
	}
	if i := strings.Index(s, "+"); i >= 0 {
		s = s[:i]
	}
	parts := strings.SplitN(s, ".", 3)
	major, err := strconv.ParseUint(parts[0], 10, 64)
	if err != nil {
		return semverParts{}, false
	}
	var minor, patch uint64
	if len(parts) > 1 {
		minor, err = strconv.ParseUint(parts[1], 10, 64)
		if err != nil {
			return semverParts{}, false
		}
	}
	if len(parts) > 2 {
		patch, err = strconv.ParseUint(parts[2], 10, 64)
		if err != nil {
			return semverParts{}, false
		}
	}
	return semverParts{major: major, minor: minor, patch: patch, pre: pre}, true
}

func compareSemver(a, b semverParts) int {
	switch {
	case a.major != b.major:
		if a.major > b.major {
			return 1
		}
		return -1
	case a.minor != b.minor:
		if a.minor > b.minor {
			return 1
		}
		return -1
	case a.patch != b.patch:
		if a.patch > b.patch {
			return 1
		}
		return -1
	case a.pre < b.pre:
		return -1
	case a.pre > b.pre:
		return 1
	}
	return 0
}

// evaluateConditions returns true iff all conds match (AND).
func evaluateConditions(conds []Condition, ctx EvalContext, rs *Ruleset, seenSegments map[string]bool) bool {
	for _, c := range conds {
		if !matchCondition(c, ctx, rs, seenSegments) {
			return false
		}
	}
	return true
}
