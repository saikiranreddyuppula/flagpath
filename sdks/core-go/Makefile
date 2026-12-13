# Build the WASM evaluator.
#
# Preferred: TinyGo with target=wasi → produces a WASI-compatible module
# loadable by wasmtime / wasmer / wasm3 (used by Python/Java/Rust hosts).
#
# Fallback: Go's stock GOOS=js GOARCH=wasm → produces a js/wasm module
# loadable by browser/Node only (used by the JS SDK). Non-Go hosts that need
# WASI should install TinyGo and re-run `make wasm`.

WASM_OUT := dist/core.wasm

.PHONY: wasm wasm-tinygo wasm-go test clean

wasm:
	@mkdir -p dist
	@if command -v tinygo >/dev/null 2>&1; then \
		echo "Using TinyGo (WASI target)"; \
		$(MAKE) wasm-tinygo; \
	else \
		echo "TinyGo not found — falling back to GOOS=js GOARCH=wasm"; \
		echo "(non-Go hosts that need WASI: install TinyGo and rerun)"; \
		$(MAKE) wasm-go; \
	fi
	@echo "Built: $(WASM_OUT) ($$(wc -c < $(WASM_OUT)) bytes)"

wasm-tinygo:
	tinygo build -o $(WASM_OUT) -target=wasi -no-debug ./cmd/wasm

wasm-go:
	GOOS=js GOARCH=wasm go build -trimpath -buildvcs=false -o $(WASM_OUT) ./cmd/wasm

test:
	go test ./...

clean:
	rm -rf dist
