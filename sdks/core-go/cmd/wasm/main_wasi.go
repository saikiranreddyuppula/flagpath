//go:build !js && wasm

package main

import (
	"encoding/json"
	"unsafe"

	core "github.com/saikiranreddyuppula/flagpath/sdks/core-go"
)

// WASI calling convention.
//
// Hosts running this artifact (wasmtime, wasmer, wasm3) load the module and
// call the exported functions directly. The convention:
//
//	alloc(size: u32) -> ptr: u32           // returns linear-memory pointer
//	dealloc(ptr: u32, size: u32)
//	evaluate_call(input_ptr: u32, input_len: u32) -> u64
//	    high 32 bits = output ptr in linear memory
//	    low  32 bits = output length in bytes
//
// `input_ptr/len` points to a UTF-8 JSON object:
//
//	{ "ruleset": {...}, "flagKey": "...", "context": {...} }
//
// `output_ptr/len` points to a UTF-8 JSON object matching core.EvalResult.
// Hosts MUST call dealloc(output_ptr, output_len) when done.

// State the host pinned via alloc() so the GC doesn't collect it. We hand back
// raw pointers; their lifetime is owned by the host.
var pinned = map[uintptr][]byte{}

//export alloc
func alloc(size uint32) uint32 {
	buf := make([]byte, size)
	ptr := unsafe.Pointer(&buf[0])
	pinned[uintptr(ptr)] = buf
	return uint32(uintptr(ptr))
}

//export dealloc
func dealloc(ptr uint32, _ uint32) {
	delete(pinned, uintptr(ptr))
}

//export evaluate_call
func evaluate_call(inputPtr uint32, inputLen uint32) uint64 {
	input := unsafe.Slice((*byte)(unsafe.Pointer(uintptr(inputPtr))), int(inputLen))

	var req struct {
		Ruleset json.RawMessage `json:"ruleset"`
		FlagKey string          `json:"flagKey"`
		Context json.RawMessage `json:"context"`
	}
	var resBytes []byte
	if err := json.Unmarshal(input, &req); err != nil {
		fallback, _ := json.Marshal(core.EvalResult{Reason: core.ReasonErrorCode("PARSE_ERROR")})
		resBytes = fallback
	} else {
		out, err := core.EvaluateJSON([]byte(req.Ruleset), req.FlagKey, []byte(req.Context))
		if err != nil {
			fallback, _ := json.Marshal(core.EvalResult{FlagKey: req.FlagKey, Reason: core.ReasonErrorCode("PARSE_ERROR")})
			resBytes = fallback
		} else {
			resBytes = out
		}
	}

	outLen := uint32(len(resBytes))
	outPtr := alloc(outLen)
	copy(unsafe.Slice((*byte)(unsafe.Pointer(uintptr(outPtr))), int(outLen)), resBytes)
	return (uint64(outPtr) << 32) | uint64(outLen)
}

func keepAlive() {}
