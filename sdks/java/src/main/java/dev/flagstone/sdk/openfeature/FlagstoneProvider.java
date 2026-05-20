package dev.flagstone.sdk.openfeature;

import dev.flagstone.sdk.Client;
import dev.flagstone.sdk.types.EvalResult;
import dev.openfeature.sdk.ErrorCode;
import dev.openfeature.sdk.EvaluationContext;
import dev.openfeature.sdk.FeatureProvider;
import dev.openfeature.sdk.Metadata;
import dev.openfeature.sdk.ProviderEvaluation;
import dev.openfeature.sdk.Reason;
import dev.openfeature.sdk.Value;

import java.util.HashMap;
import java.util.Map;

/**
 * OpenFeature provider for Flagstone. Compile-time dependency on
 * {@code dev.openfeature:sdk}.
 */
public class FlagstoneProvider implements FeatureProvider {

    private final Client client;

    public FlagstoneProvider(Client client) {
        this.client = client;
    }

    @Override
    public Metadata getMetadata() {
        return () -> "flagstone";
    }

    private static boolean isError(EvalResult r) {
        return dev.flagstone.sdk.types.Reason.ERROR.equals(r.reason().kind());
    }

    private static String errorCodeOrGeneral(EvalResult r) {
        String code = r.reason().errorCode();
        return code == null ? "GENERAL" : code;
    }

    @Override
    public ProviderEvaluation<Boolean> getBooleanEvaluation(
            String key, Boolean defaultValue, EvaluationContext ctx) {
        EvalResult r = client.evaluate(key, toMap(ctx));
        if (isError(r)) {
            return ProviderEvaluation.<Boolean>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode("FLAG_NOT_FOUND".equals(r.reason().errorCode())
                    ? ErrorCode.FLAG_NOT_FOUND : ErrorCode.GENERAL)
                .build();
        }
        if (!(r.value() instanceof Boolean)) {
            return ProviderEvaluation.<Boolean>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.TYPE_MISMATCH)
                .build();
        }
        return ProviderEvaluation.<Boolean>builder()
            .value((Boolean) r.value())
            .variant(r.variant())
            .reason(mapReason(r.reason().kind()))
            .build();
    }

    @Override
    public ProviderEvaluation<String> getStringEvaluation(
            String key, String defaultValue, EvaluationContext ctx) {
        EvalResult r = client.evaluate(key, toMap(ctx));
        if (isError(r)) {
            return ProviderEvaluation.<String>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.GENERAL)
                .build();
        }
        if (!(r.value() instanceof String)) {
            return ProviderEvaluation.<String>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.TYPE_MISMATCH)
                .build();
        }
        return ProviderEvaluation.<String>builder()
            .value((String) r.value())
            .variant(r.variant())
            .reason(mapReason(r.reason().kind()))
            .build();
    }

    @Override
    public ProviderEvaluation<Integer> getIntegerEvaluation(
            String key, Integer defaultValue, EvaluationContext ctx) {
        EvalResult r = client.evaluate(key, toMap(ctx));
        if (isError(r) || !(r.value() instanceof Number)) {
            return ProviderEvaluation.<Integer>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.TYPE_MISMATCH)
                .build();
        }
        return ProviderEvaluation.<Integer>builder()
            .value(((Number) r.value()).intValue())
            .variant(r.variant())
            .reason(mapReason(r.reason().kind()))
            .build();
    }

    @Override
    public ProviderEvaluation<Double> getDoubleEvaluation(
            String key, Double defaultValue, EvaluationContext ctx) {
        EvalResult r = client.evaluate(key, toMap(ctx));
        if (isError(r) || !(r.value() instanceof Number)) {
            return ProviderEvaluation.<Double>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.TYPE_MISMATCH)
                .build();
        }
        return ProviderEvaluation.<Double>builder()
            .value(((Number) r.value()).doubleValue())
            .variant(r.variant())
            .reason(mapReason(r.reason().kind()))
            .build();
    }

    @Override
    public ProviderEvaluation<Value> getObjectEvaluation(
            String key, Value defaultValue, EvaluationContext ctx) {
        EvalResult r = client.evaluate(key, toMap(ctx));
        if (isError(r) || r.value() == null) {
            return ProviderEvaluation.<Value>builder()
                .value(defaultValue)
                .reason(Reason.ERROR.toString())
                .errorCode(ErrorCode.GENERAL)
                .build();
        }
        return ProviderEvaluation.<Value>builder()
            .value(Value.objectToValue(r.value()))
            .variant(r.variant())
            .reason(mapReason(r.reason().kind()))
            .build();
    }

    private static Map<String, Object> toMap(EvaluationContext ctx) {
        Map<String, Object> out = new HashMap<>();
        if (ctx == null) return out;
        if (ctx.getTargetingKey() != null && !ctx.getTargetingKey().isEmpty()) {
            out.put("userId", ctx.getTargetingKey());
        }
        ctx.asMap().forEach((k, v) -> out.put(k, v == null ? null : v.asObject()));
        return out;
    }

    /**
     * Map our reason kinds onto OpenFeature's canonical reason vocabulary.
     * Most kinds pass through unchanged because we already use the
     * LaunchDarkly-canonical names; ARCHIVED collapses onto DISABLED and
     * PREREQUISITE_CYCLE is reported as ERROR.
     */
    private static String mapReason(String kind) {
        if (kind == null) return Reason.DEFAULT.toString();
        return switch (kind) {
            case "TARGETING_MATCH" -> Reason.TARGETING_MATCH.toString();
            case "FALLTHROUGH" -> "FALLTHROUGH";
            case "DISABLED", "ARCHIVED" -> Reason.DISABLED.toString();
            case "PREREQUISITE_FAILED" -> "PREREQUISITE_FAILED";
            case "PREREQUISITE_CYCLE", "ERROR" -> Reason.ERROR.toString();
            default -> kind;
        };
    }
}
