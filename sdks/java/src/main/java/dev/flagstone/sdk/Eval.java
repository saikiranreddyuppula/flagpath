package dev.flagstone.sdk;

import com.dylibso.chicory.log.SystemLogger;
import com.dylibso.chicory.runtime.ExportFunction;
import com.dylibso.chicory.runtime.HostImports;
import com.dylibso.chicory.runtime.Instance;
import com.dylibso.chicory.runtime.Memory;
import com.dylibso.chicory.runtime.Module;
import com.dylibso.chicory.wasi.WasiOptions;
import com.dylibso.chicory.wasi.WasiPreview1;
import com.dylibso.chicory.wasm.types.Value;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.flagstone.sdk.types.EvalResult;
import dev.flagstone.sdk.types.Ruleset;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * Loads core.wasm via chicory (pure-Java, no native deps) and exposes
 * {@link #evaluate}. Calling convention follows
 * {@code sdks/core-go/wasm-host.md}.
 */
public final class Eval {

    private static final ObjectMapper M = new ObjectMapper();

    private final Instance instance;
    private final Memory memory;
    private final ExportFunction alloc;
    private final ExportFunction dealloc;
    private final ExportFunction evaluateCall;

    private Eval(Instance instance) {
        this.instance = instance;
        this.memory = instance.memory();
        this.alloc = instance.export("alloc");
        this.evaluateCall = instance.export("evaluate_call");
        ExportFunction maybeDealloc;
        try {
            maybeDealloc = instance.export("dealloc");
        } catch (Throwable t) {
            maybeDealloc = null;
        }
        this.dealloc = maybeDealloc;
    }

    public static Eval load(Path wasmFile) throws IOException {
        if (!Files.exists(wasmFile)) {
            throw new IOException(
                "core.wasm not found at " + wasmFile +
                " - run `make -C sdks/core-go wasm` to build it.");
        }
        byte[] bytes = Files.readAllBytes(wasmFile);
        return loadFromBytes(bytes);
    }

    public static Eval loadFromBytes(byte[] bytes) {
        WasiOptions options = WasiOptions.builder().inheritSystem().build();
        try (WasiPreview1 wasi = new WasiPreview1(new SystemLogger(), options)) {
            HostImports imports = new HostImports(wasi.toHostFunctions());
            Module module = Module.builder(bytes).withHostImports(imports).build();
            Instance instance = module.instantiate();
            return new Eval(instance);
        }
    }

    /**
     * Evaluate a flag using the supplied ruleset and context.
     */
    public EvalResult evaluate(Ruleset ruleset, String flagKey, Map<String, Object> context) {
        if (alloc == null || evaluateCall == null) {
            throw new IllegalStateException("core.wasm missing required exports");
        }
        try {
            String json = M.writeValueAsString(Map.of(
                "ruleset", ruleset.raw(),
                "flag_key", flagKey,
                "context", context == null ? Map.of() : context
            ));
            byte[] payload = json.getBytes(StandardCharsets.UTF_8);
            int len = payload.length;
            int ptr = (int) alloc.apply(Value.i32(len))[0].asInt();
            for (int i = 0; i < payload.length; i++) {
                memory.writeByte(ptr + i, payload[i]);
            }
            long packed = evaluateCall.apply(Value.i32(ptr), Value.i32(len))[0].asLong();
            int outPtr = (int) ((packed >> 32) & 0xFFFFFFFFL);
            int outLen = (int) (packed & 0xFFFFFFFFL);
            byte[] out = memory.readBytes(outPtr, outLen);
            if (dealloc != null) {
                try { dealloc.apply(Value.i32(ptr), Value.i32(len)); } catch (Throwable ignore) { }
                try { dealloc.apply(Value.i32(outPtr), Value.i32(outLen)); } catch (Throwable ignore) { }
            }
            return M.readValue(out, EvalResult.class);
        } catch (Exception e) {
            throw new RuntimeException("flagstone evaluate failed: " + e.getMessage(), e);
        }
    }
}
