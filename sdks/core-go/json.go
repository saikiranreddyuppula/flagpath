package core

import (
	"encoding/json"
	"fmt"
)

// rawCondition is the wire shape that may use a few different operator name
// aliases. We normalize on unmarshal so the evaluator only sees one spelling.
type rawCondition struct {
	Attribute string          `json:"attribute"`
	Op        string          `json:"op"`
	Values    json.RawMessage `json:"values"`
}

var opAliases = map[string]string{
	"in":          "in",
	"is_in":       "in",
	"isIn":        "in",
	"notIn":       "notIn",
	"not_in":      "notIn",
	"isNotIn":     "notIn",
	"equals":      "equals",
	"eq":          "equals",
	"==":          "equals",
	"notEquals":   "notEquals",
	"neq":         "notEquals",
	"!=":          "notEquals",
	"contains":    "contains",
	"notContains": "notContains",
	"startsWith":  "startsWith",
	"starts_with": "startsWith",
	"endsWith":    "endsWith",
	"ends_with":   "endsWith",
	"matches":     "matches",
	"regex":       "matches",
	"gt":          "gt",
	">":           "gt",
	"gte":         "gte",
	">=":          "gte",
	"lt":          "lt",
	"<":           "lt",
	"lte":         "lte",
	"<=":          "lte",
	"inSegment":   "inSegment",
	"in_segment":  "inSegment",
}

// UnmarshalJSON normalizes the operator name and accepts values either as a
// string or as an array of stringifiable scalars.
func (c *Condition) UnmarshalJSON(b []byte) error {
	var raw rawCondition
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	c.Attribute = raw.Attribute
	if normalized, ok := opAliases[raw.Op]; ok {
		c.Op = normalized
	} else {
		c.Op = raw.Op
	}

	if len(raw.Values) == 0 || string(raw.Values) == "null" {
		c.Values = nil
		return nil
	}
	// Try array of strings first; fall back to coercion of mixed scalars.
	var asStrings []string
	if err := json.Unmarshal(raw.Values, &asStrings); err == nil {
		c.Values = asStrings
		return nil
	}
	var asAny []interface{}
	if err := json.Unmarshal(raw.Values, &asAny); err == nil {
		c.Values = make([]string, 0, len(asAny))
		for _, v := range asAny {
			c.Values = append(c.Values, fmt.Sprintf("%v", v))
		}
		return nil
	}
	// Last resort: a single scalar.
	var scalar interface{}
	if err := json.Unmarshal(raw.Values, &scalar); err != nil {
		return err
	}
	c.Values = []string{fmt.Sprintf("%v", scalar)}
	return nil
}
