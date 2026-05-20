package dev.flagstone.sdk;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.flagstone.sdk.types.EvalResult;
import dev.flagstone.sdk.types.Reason;
import dev.flagstone.sdk.types.Ruleset;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Flagstone client. Polls the SDK config endpoint, evaluates flags via the
 * shared WASM evaluator, and buffers analytics events.
 */
public final class Client implements AutoCloseable {

    private static final ObjectMapper M = new ObjectMapper();
    private static final int FLUSH_AT_EVENTS = 100;
    private static final long FLUSH_INTERVAL_SECONDS = 30;

    public static final class Options {
        public String apiKey;
        public String baseUrl = "http://localhost:8080";
        public long pollIntervalSeconds = 30;
        public Path wasmPath;
        public Logger logger = Logger.getLogger("flagstone");
        public HttpClient httpClient;
    }

    private final Options opts;
    private final HttpClient http;
    private final ScheduledExecutorService executor;
    private final AtomicReference<Ruleset> ruleset = new AtomicReference<>(null);
    private final AtomicReference<String> etag = new AtomicReference<>(null);
    private final AtomicBoolean started = new AtomicBoolean(false);
    private Eval evaluator;
    private final List<Map<String, Object>> events = new ArrayList<>();

    public Client(Options opts) {
        this.opts = Objects.requireNonNull(opts);
        if (opts.apiKey == null
                || (!opts.apiKey.startsWith("flg_sk_")
                    && !opts.apiKey.startsWith("flg_ck_")
                    && !opts.apiKey.startsWith("flg_dk_"))) {
            throw new IllegalArgumentException(
                "apiKey must be a Flagstone key (flg_sk_, flg_ck_, or flg_dk_)");
        }
        this.http = opts.httpClient != null ? opts.httpClient
                : HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        ScheduledThreadPoolExecutor exec = new ScheduledThreadPoolExecutor(2, r -> {
            Thread t = new Thread(r, "flagstone-bg");
            t.setDaemon(true);
            return t;
        });
        exec.setRemoveOnCancelPolicy(true);
        this.executor = exec;
    }

    public synchronized void start() throws IOException {
        if (started.get()) return;
        Path path = opts.wasmPath != null ? opts.wasmPath : findDefaultWasm();
        if (path == null) {
            throw new IOException(
                "core.wasm not found - run `make -C sdks/core-go wasm`");
        }
        evaluator = Eval.load(path);
        fetchConfigOnce();
        executor.scheduleAtFixedRate(this::pollSafely,
            opts.pollIntervalSeconds, opts.pollIntervalSeconds, TimeUnit.SECONDS);
        executor.scheduleAtFixedRate(this::flushSafely,
            FLUSH_INTERVAL_SECONDS, FLUSH_INTERVAL_SECONDS, TimeUnit.SECONDS);
        started.set(true);
    }

    @Override
    public synchronized void close() {
        started.set(false);
        executor.shutdownNow();
        try {
            executor.awaitTermination(2, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        flushEvents();
    }

    public EvalResult evaluate(String flagKey, Map<String, Object> context) {
        Ruleset rs = ruleset.get();
        if (rs == null || evaluator == null) {
            return new EvalResult("", null, Reason.error("NO_RULESET"));
        }
        try {
            EvalResult r = evaluator.evaluate(rs, flagKey, context);
            record(flagKey, r.variant());
            return r;
        } catch (RuntimeException e) {
            opts.logger.log(Level.WARNING, "flagstone eval failed", e);
            return new EvalResult("", null, Reason.error("EVAL_ERROR"));
        }
    }

    private static boolean isError(EvalResult r) {
        return Reason.ERROR.equals(r.reason().kind());
    }

    public boolean boolVariation(String flagKey, Map<String, Object> ctx, boolean def) {
        EvalResult r = evaluate(flagKey, ctx);
        if (isError(r) || !(r.value() instanceof Boolean)) return def;
        return (Boolean) r.value();
    }

    public String stringVariation(String flagKey, Map<String, Object> ctx, String def) {
        EvalResult r = evaluate(flagKey, ctx);
        if (isError(r) || !(r.value() instanceof String)) return def;
        return (String) r.value();
    }

    public double numberVariation(String flagKey, Map<String, Object> ctx, double def) {
        EvalResult r = evaluate(flagKey, ctx);
        if (isError(r) || !(r.value() instanceof Number)) return def;
        return ((Number) r.value()).doubleValue();
    }

    public Object jsonVariation(String flagKey, Map<String, Object> ctx, Object def) {
        EvalResult r = evaluate(flagKey, ctx);
        if (isError(r) || r.value() == null) return def;
        return r.value();
    }

    // -- internals ----------------------------------------------------

    private void pollSafely() {
        try {
            fetchConfigOnce();
        } catch (Exception e) {
            opts.logger.log(Level.WARNING, "flagstone poll error", e);
        }
    }

    private void flushSafely() {
        try {
            flushEvents();
        } catch (Exception e) {
            opts.logger.log(Level.WARNING, "flagstone flush error", e);
        }
    }

    boolean fetchConfigOnce() {
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder()
                .GET()
                .timeout(Duration.ofSeconds(10))
                .uri(URI.create(stripTrailingSlash(opts.baseUrl) + "/api/v1/sdk/v1/config"))
                .header("Authorization", "Bearer " + opts.apiKey);
            String et = etag.get();
            if (et != null) b = b.header("If-None-Match", et);
            HttpResponse<byte[]> res = http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (res.statusCode() == 304) return false;
            if (res.statusCode() / 100 != 2) {
                opts.logger.warning("flagstone config fetch returned " + res.statusCode());
                return false;
            }
            Optional<String> hdr = res.headers().firstValue("etag");
            hdr.ifPresent(etag::set);
            Ruleset rs = M.readValue(res.body(), Ruleset.class);
            ruleset.set(rs);
            return true;
        } catch (IOException | InterruptedException e) {
            opts.logger.log(Level.WARNING, "flagstone config fetch failed", e);
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            return false;
        }
    }

    private synchronized void record(String flagKey, String variant) {
        Map<String, Object> ev = new HashMap<>();
        ev.put("flagKey", flagKey);
        ev.put("variant", variant);
        ev.put("ts", Instant.now().toString());
        events.add(ev);
        if (events.size() >= FLUSH_AT_EVENTS) {
            flushEvents();
        }
    }

    public synchronized void flushEvents() {
        if (events.isEmpty()) return;
        List<Map<String, Object>> batch = new ArrayList<>(events);
        events.clear();
        try {
            byte[] body = M.writeValueAsBytes(Map.of("events", batch));
            HttpRequest req = HttpRequest.newBuilder()
                .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                .timeout(Duration.ofSeconds(10))
                .uri(URI.create(stripTrailingSlash(opts.baseUrl) + "/api/v1/sdk/v1/events"))
                .header("Authorization", "Bearer " + opts.apiKey)
                .header("Content-Type", "application/json")
                .build();
            HttpResponse<Void> res = http.send(req, HttpResponse.BodyHandlers.discarding());
            if (res.statusCode() / 100 != 2) {
                opts.logger.warning("flagstone events POST returned " + res.statusCode());
            }
        } catch (Exception e) {
            opts.logger.log(Level.WARNING, "flagstone events POST failed", e);
            // Drop batch; analytics are best-effort.
        }
    }

    private static String stripTrailingSlash(String s) {
        if (s == null || s.isEmpty()) return s;
        int i = s.length();
        while (i > 0 && s.charAt(i - 1) == '/') i--;
        return s.substring(0, i);
    }

    static Path findDefaultWasm() {
        Path[] guesses = new Path[] {
            Paths.get("sdks/core-go/dist/core.wasm"),
            Paths.get("../core-go/dist/core.wasm"),
            Paths.get("../../core-go/dist/core.wasm"),
        };
        for (Path p : guesses) {
            if (java.nio.file.Files.exists(p)) return p.toAbsolutePath();
        }
        return null;
    }
}
