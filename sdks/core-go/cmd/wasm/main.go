// Build with either:
//
//	tinygo build -o ../../dist/core.wasm -target=wasi .   (preferred — WASI artifact, callable from Python/Java/Rust hosts)
//	GOOS=js GOARCH=wasm go build -o ../../dist/core.wasm . (fallback — js/wasm artifact, callable from browser/Node only)
//
// The build constraints in main_js.go and main_wasi.go select the right
// entrypoint. This file is a no-op stub for native (non-wasm) builds so that
// `go build ./...` and `go test ./...` succeed on the development host.
package main

func main() {
	// Real entrypoint lives in main_js.go (browser/Node) or main_wasi.go
	// (TinyGo/WASI). The build tag selects which is compiled.
	keepAlive()
}
