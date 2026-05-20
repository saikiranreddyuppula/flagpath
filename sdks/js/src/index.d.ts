// Type declarations for @flagstone/sdk consumer DX.

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  pollIntervalSeconds?: number;
  logger?: Pick<Console, "warn" | "info" | "debug" | "error">;
  fetch?: typeof fetch;
  /** Browser: URL to load core.wasm from (e.g. "/core.wasm"). */
  wasmUrl?: string;
  /** Node: filesystem path to core.wasm. */
  wasmPath?: string;
  /** Pre-loaded WASM bytes. */
  wasmBytes?: ArrayBuffer | Uint8Array;
}

export interface Reason {
  kind:
    | "TARGETING_MATCH"
    | "FALLTHROUGH"
    | "DISABLED"
    | "ARCHIVED"
    | "PREREQUISITE_FAILED"
    | "PREREQUISITE_CYCLE"
    | "ERROR";
  rule_id?: string;
  prerequisite_flag?: string;
  prerequisite_variant?: string;
  error_code?: string;
}

export interface EvalResult {
  variant: string;
  value: unknown;
  reason: Reason;
}

export type EvalContext = Record<string, unknown>;

export class Client {
  constructor(opts: ClientOptions);
  start(): Promise<void>;
  stop(): Promise<void>;
  evaluate(flagKey: string, context?: EvalContext): EvalResult;
  bool_variation(flagKey: string, context: EvalContext, defaultValue: boolean): boolean;
  string_variation(flagKey: string, context: EvalContext, defaultValue: string): string;
  number_variation(flagKey: string, context: EvalContext, defaultValue: number): number;
  json_variation<T = unknown>(flagKey: string, context: EvalContext, defaultValue: T): T;
  flushEvents(): Promise<void>;
}

export class FlagstoneProvider {
  constructor(client: Client);
  metadata: { name: string };
  initialize(): Promise<void>;
  onClose(): Promise<void>;
  resolveBooleanEvaluation(key: string, defaultValue: boolean, ctx: EvalContext): unknown;
  resolveStringEvaluation(key: string, defaultValue: string, ctx: EvalContext): unknown;
  resolveNumberEvaluation(key: string, defaultValue: number, ctx: EvalContext): unknown;
  resolveObjectEvaluation<T>(key: string, defaultValue: T, ctx: EvalContext): unknown;
}

export default Client;
