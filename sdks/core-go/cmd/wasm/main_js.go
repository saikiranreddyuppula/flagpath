//go:build js && wasm

package main

import (
	"encoding/json"
	"syscall/js"

	core "github.com/saikiranreddyuppula/flagpath/sdks/core-go"
)

// evaluate(rulesetJson, flagKey, contextJson) → string (JSON of EvalResult).
//
// Hosts running this artifact are JavaScript runtimes (browser, Node, Deno).
// They load wasm_exec.js, instantiate the module, then call:
//
//	const result = JSON.parse(globalThis.flagpathEvaluate(rulesetJson, flagKey, contextJson));
//
// All three arguments are JS strings; the return is a JS string of JSON.
// On failure the result has reason:"ERROR" and an error_code field.
func evaluate(this js.Value, args []js.Value) interface{} {
	if len(args) < 3 {
		out, _ := json.Marshal(core.EvalResult{Reason: core.ReasonErrorCode("INVALID_ARGS")})
		return string(out)
	}
	rsBytes := []byte(args[0].String())
	flagKey := args[1].String()
	ctxBytes := []byte(args[2].String())
	out, err := core.EvaluateJSON(rsBytes, flagKey, ctxBytes)
	if err != nil {
		fallback, _ := json.Marshal(core.EvalResult{
			FlagKey: flagKey,
			Reason:  core.ReasonErrorCode("PARSE_ERROR"),
		})
		return string(fallback)
	}
	return string(out)
}

func keepAlive() {
	c := make(chan struct{}, 0)
	js.Global().Set("flagpathEvaluate", js.FuncOf(evaluate))
	<-c
}
