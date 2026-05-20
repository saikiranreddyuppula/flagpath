//go:build !wasm

package main

// keepAlive is a no-op on native (non-wasm) builds so the package compiles
// during `go test ./...` on the host. The wasm builds override it via
// build-tagged main_js.go / main_wasi.go.
func keepAlive() {}
