package dev.flagstone.sdk.types;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.Objects;

/**
 * Structured evaluation reason.
 *
 * <p>The wire shape (kind / rule_id / prerequisite_flag / prerequisite_variant
 * / error_code) matches the Rust backend evaluator at
 * {@code backend/src/evaluator/types.rs} and every other Flagstone SDK so
 * consumers see the same JSON regardless of evaluation path.
 */
public final class Reason {
    public static final String TARGETING_MATCH = "TARGETING_MATCH";
    public static final String FALLTHROUGH = "FALLTHROUGH";
    public static final String DISABLED = "DISABLED";
    public static final String ARCHIVED = "ARCHIVED";
    public static final String PREREQUISITE_FAILED = "PREREQUISITE_FAILED";
    public static final String PREREQUISITE_CYCLE = "PREREQUISITE_CYCLE";
    public static final String ERROR = "ERROR";

    private final String kind;
    private final String ruleId;
    private final String prerequisiteFlag;
    private final String prerequisiteVariant;
    private final String errorCode;

    public Reason(String kind, String ruleId, String prerequisiteFlag,
                  String prerequisiteVariant, String errorCode) {
        this.kind = kind == null ? ERROR : kind;
        this.ruleId = ruleId;
        this.prerequisiteFlag = prerequisiteFlag;
        this.prerequisiteVariant = prerequisiteVariant;
        this.errorCode = errorCode;
    }

    public String kind() { return kind; }
    public String ruleId() { return ruleId; }
    public String prerequisiteFlag() { return prerequisiteFlag; }
    public String prerequisiteVariant() { return prerequisiteVariant; }
    public String errorCode() { return errorCode; }

    public static Reason of(String kind) {
        return new Reason(kind, null, null, null, null);
    }

    public static Reason rule(String ruleId) {
        return new Reason(TARGETING_MATCH, ruleId, null, null, null);
    }

    public static Reason prereq(String flag, String variant) {
        return new Reason(PREREQUISITE_FAILED, null, flag, variant, null);
    }

    public static Reason error(String code) {
        return new Reason(ERROR, null, null, null, code);
    }

    /**
     * Parse a JSON value into a Reason. Accepts either the canonical object
     * form ({@code {"kind": "...", "rule_id": "..."}}) or the legacy
     * colon-string form ({@code "RULE_MATCH:r1"}) for graceful upgrades from
     * older WASM builds.
     */
    public static Reason fromJson(JsonNode node) {
        if (node == null || node.isNull()) {
            return error("UNKNOWN");
        }
        if (node.isObject()) {
            return new Reason(
                node.has("kind") ? node.get("kind").asText() : ERROR,
                node.hasNonNull("rule_id") ? node.get("rule_id").asText() : null,
                node.hasNonNull("prerequisite_flag") ? node.get("prerequisite_flag").asText() : null,
                node.hasNonNull("prerequisite_variant") ? node.get("prerequisite_variant").asText() : null,
                node.hasNonNull("error_code") ? node.get("error_code").asText() : null
            );
        }
        if (node.isTextual()) {
            String s = node.asText();
            int colon = s.indexOf(':');
            String head = colon < 0 ? s : s.substring(0, colon);
            String tail = colon < 0 ? "" : s.substring(colon + 1);
            return switch (head) {
                case "RULE_MATCH", "TARGETING_MATCH" -> tail.isEmpty() ? of(TARGETING_MATCH) : rule(tail);
                case "DEFAULT", "FALLTHROUGH" -> of(FALLTHROUGH);
                case "PREREQUISITE_FAILED" -> tail.isEmpty()
                        ? of(PREREQUISITE_FAILED)
                        : prereq(tail, "");
                case "FLAG_NOT_FOUND" -> error("FLAG_NOT_FOUND");
                case "ERROR" -> tail.isEmpty() ? of(ERROR) : error(tail);
                default -> of(head);
            };
        }
        return error("UNKNOWN");
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Reason that)) return false;
        return Objects.equals(kind, that.kind)
                && Objects.equals(ruleId, that.ruleId)
                && Objects.equals(prerequisiteFlag, that.prerequisiteFlag)
                && Objects.equals(prerequisiteVariant, that.prerequisiteVariant)
                && Objects.equals(errorCode, that.errorCode);
    }

    @Override
    public int hashCode() {
        return Objects.hash(kind, ruleId, prerequisiteFlag, prerequisiteVariant, errorCode);
    }

    @Override
    public String toString() {
        StringBuilder b = new StringBuilder("Reason{kind=").append(kind);
        if (ruleId != null) b.append(", ruleId=").append(ruleId);
        if (prerequisiteFlag != null) b.append(", prerequisiteFlag=").append(prerequisiteFlag);
        if (prerequisiteVariant != null) b.append(", prerequisiteVariant=").append(prerequisiteVariant);
        if (errorCode != null) b.append(", errorCode=").append(errorCode);
        return b.append('}').toString();
    }
}
