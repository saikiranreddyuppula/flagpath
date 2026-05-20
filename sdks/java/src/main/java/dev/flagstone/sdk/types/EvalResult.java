package dev.flagstone.sdk.types;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.Objects;

/**
 * Result of a flag evaluation.
 *
 * <p>{@code reason} is a structured object whose wire shape matches the Rust
 * backend evaluator and every other Flagstone SDK exactly. See
 * {@link Reason}.
 */
public final class EvalResult {
    private final String variant;
    private final Object value;
    private final Reason reason;

    public EvalResult(
            @JsonProperty("variant") String variant,
            @JsonProperty("value") Object value,
            @JsonProperty("reason") JsonNode reason) {
        this.variant = variant == null ? "" : variant;
        this.value = value;
        this.reason = Reason.fromJson(reason);
    }

    public EvalResult(String variant, Object value, Reason reason) {
        this.variant = variant == null ? "" : variant;
        this.value = value;
        this.reason = reason == null ? Reason.error("UNKNOWN") : reason;
    }

    public String variant() { return variant; }
    public Object value() { return value; }
    public Reason reason() { return reason; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof EvalResult that)) return false;
        return Objects.equals(variant, that.variant)
                && Objects.equals(value, that.value)
                && Objects.equals(reason, that.reason);
    }

    @Override
    public int hashCode() {
        return Objects.hash(variant, value, reason);
    }

    @Override
    public String toString() {
        return "EvalResult{variant=" + variant + ", value=" + value + ", reason=" + reason + "}";
    }
}
