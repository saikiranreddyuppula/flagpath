package dev.flagstone.sdk.types;

import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.HashMap;
import java.util.Map;

/**
 * Opaque envelope for the JSON ruleset returned by /api/v1/sdk/v1/config. The
 * SDK does not interpret the structure - it forwards the JSON to the WASM
 * evaluator verbatim.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public final class Ruleset {
    private final Map<String, Object> raw = new HashMap<>();

    @JsonAnyGetter
    public Map<String, Object> raw() { return raw; }

    @JsonAnySetter
    public void put(String key, Object value) {
        raw.put(key, value);
    }

    public String etag() {
        Object v = raw.get("etag");
        return v == null ? null : v.toString();
    }
}
