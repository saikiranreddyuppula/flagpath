// Minimal OpenFeature provider. Implements the subset of FeatureProvider
// surface area documented for @openfeature/server-sdk; it is duck-typed so
// the SDK has no hard dependency on the OpenFeature package.

export class FlagstoneProvider {
  constructor(client) {
    if (!client) throw new Error("client required");
    this.client = client;
    this.metadata = { name: "flagstone" };
    this.runsOn = "server";
  }

  async initialize() {
    if (!this.client.started) {
      await this.client.start();
    }
  }

  async onClose() {
    await this.client.stop();
  }

  _evalCtx(ctx) {
    if (!ctx) return {};
    const out = { ...ctx };
    if (ctx.targetingKey) {
      out.userId = ctx.targetingKey;
    }
    return out;
  }

  resolveBooleanEvaluation(flagKey, defaultValue, context) {
    const r = this.client.evaluate(flagKey, this._evalCtx(context));
    return this._toResolution(r, defaultValue, "boolean");
  }

  resolveStringEvaluation(flagKey, defaultValue, context) {
    const r = this.client.evaluate(flagKey, this._evalCtx(context));
    return this._toResolution(r, defaultValue, "string");
  }

  resolveNumberEvaluation(flagKey, defaultValue, context) {
    const r = this.client.evaluate(flagKey, this._evalCtx(context));
    return this._toResolution(r, defaultValue, "number");
  }

  resolveObjectEvaluation(flagKey, defaultValue, context) {
    const r = this.client.evaluate(flagKey, this._evalCtx(context));
    return this._toResolution(r, defaultValue, "object");
  }

  _toResolution(r, defaultValue, kind) {
    const reasonKind = r?.reason?.kind ?? "ERROR";
    if (!r || reasonKind === "ERROR") {
      return {
        value: defaultValue,
        reason: "ERROR",
        errorCode: r?.reason?.error_code ?? "GENERAL",
      };
    }
    let value = r.value;
    let mismatch = false;
    if (kind === "boolean" && typeof value !== "boolean") mismatch = true;
    if (kind === "string" && typeof value !== "string") mismatch = true;
    if (kind === "number" && typeof value !== "number") mismatch = true;
    if (kind === "object" && (typeof value !== "object" || value === null)) mismatch = true;
    if (mismatch) {
      return {
        value: defaultValue,
        reason: "ERROR",
        errorCode: "TYPE_MISMATCH",
      };
    }
    return {
      value,
      variant: r.variant,
      reason: this._mapReason(reasonKind),
    };
  }

  // Map our reason kinds onto OpenFeature's canonical reason set. Most kinds
  // pass through unchanged because we already use the LaunchDarkly-canonical
  // names; ARCHIVED is collapsed onto DISABLED (OpenFeature has no archived
  // concept) and PREREQUISITE_CYCLE is reported as a generic ERROR.
  _mapReason(kind) {
    switch (kind) {
      case "TARGETING_MATCH":
      case "FALLTHROUGH":
      case "DISABLED":
      case "PREREQUISITE_FAILED":
      case "ERROR":
        return kind;
      case "ARCHIVED":
        return "DISABLED";
      case "PREREQUISITE_CYCLE":
        return "ERROR";
      default:
        return kind || "DEFAULT";
    }
  }
}
