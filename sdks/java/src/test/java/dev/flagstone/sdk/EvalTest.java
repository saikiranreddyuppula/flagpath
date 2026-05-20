package dev.flagstone.sdk;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class EvalTest {

    private static Path findWasm() {
        Path[] guesses = new Path[] {
            Paths.get("../core-go/dist/core.wasm"),
            Paths.get("sdks/core-go/dist/core.wasm"),
            Paths.get("../../core-go/dist/core.wasm"),
        };
        for (Path p : guesses) {
            if (Files.exists(p)) return p.toAbsolutePath();
        }
        return null;
    }

    @Test
    void clientRejectsBadApiKey() {
        Client.Options opts = new Client.Options();
        opts.apiKey = "not-a-flagstone-key";
        assertThrows(IllegalArgumentException.class, () -> new Client(opts));
    }

    @Test
    void clientAcceptsValidApiKey() {
        Client.Options opts = new Client.Options();
        opts.apiKey = "flg_sk_abc";
        Client c = new Client(opts);
        assertNotNull(c);
        c.close();
    }

    @Test
    void evaluatorLoadsWhenWasmAvailable() throws IOException {
        Path wasm = findWasm();
        Assumptions.assumeTrue(wasm != null,
            "core.wasm missing - run `make -C sdks/core-go wasm` to build it");
        String abi = sniffAbi(wasm);
        Assumptions.assumeTrue("wasi".equals(abi),
            "core.wasm uses the " + abi + " ABI; install TinyGo and rerun "
                + "`make -C sdks/core-go wasm` for a WASI build");
        Eval ev = Eval.load(wasm);
        assertNotNull(ev);
    }

    private static String sniffAbi(Path p) throws IOException {
        byte[] bytes = Files.readAllBytes(p);
        int len = Math.min(bytes.length, 8192);
        String head = new String(bytes, 0, len);
        if (head.contains("gojs")) return "gojs";
        if (head.contains("wasi_snapshot_preview1")) return "wasi";
        return "unknown";
    }
}
