# flagstone-sdk (Java)

Java SDK for [Flagstone](../../) feature flags. Loads the canonical evaluator
(`core.wasm`) via [chicory](https://github.com/dylibso/chicory) (pure-Java
WASM runtime — no native deps) and evaluates locally.

## Install

Maven:

```xml
<dependency>
  <groupId>dev.flagstone</groupId>
  <artifactId>flagstone-sdk</artifactId>
  <version>0.1.0</version>
</dependency>
```

## Usage

```java
import dev.flagstone.sdk.Client;
import java.nio.file.Path;
import java.util.Map;

Client.Options opts = new Client.Options();
opts.apiKey = "flg_sk_...";
opts.baseUrl = "http://localhost:8080";
opts.wasmPath = Path.of("./core.wasm");

try (Client client = new Client(opts)) {
    client.start();
    boolean v = client.boolVariation("checkout-v2", Map.of("userId", "u_42"), false);
    System.out.println(v);

    // Inspect the structured reason — same shape across every Flagstone SDK
    // and the server-side /sdk/v1/evaluate endpoint.
    var detail = client.evaluate("checkout-v2", Map.of("userId", "u_42"));
    System.out.println(detail.reason().kind() + " " + detail.reason().ruleId());
    // => "TARGETING_MATCH r1"
    //    or "FALLTHROUGH" / "DISABLED" / "PREREQUISITE_FAILED" / "ERROR"
}
```

## OpenFeature

`FlagstoneProvider` implements the upstream `dev.openfeature:sdk` (>= 1.10.0)
`FeatureProvider` interface. The dependency is declared as `<optional>true`
in this SDK's `pom.xml` so consumers must add it themselves only when they
opt into OpenFeature:

```xml
<dependency>
  <groupId>dev.openfeature</groupId>
  <artifactId>sdk</artifactId>
  <version>1.10.0</version>
</dependency>
```

```java
import dev.openfeature.sdk.OpenFeatureAPI;
import dev.flagstone.sdk.openfeature.FlagstoneProvider;

OpenFeatureAPI.getInstance().setProvider(new FlagstoneProvider(client));
```

The Flagstone `Reason.kind` is mapped onto OpenFeature's canonical reason
strings: `TARGETING_MATCH`, `FALLTHROUGH`, `DISABLED` (with `ARCHIVED`
collapsed onto it), and `ERROR` (with `PREREQUISITE_CYCLE` collapsed onto
it); `PREREQUISITE_FAILED` passes through unchanged. Error evaluations
populate `errorCode` (`FLAG_NOT_FOUND` for the matching kind, `GENERAL`
otherwise).

## Tests

```bash
mvn -q -DskipITs test
```

Tests skip the WASM check if `sdks/core-go/dist/core.wasm` is missing.
