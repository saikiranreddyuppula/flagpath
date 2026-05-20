// Node entry point - re-exports Client but the underlying eval module
// auto-detects environment and uses node:fs to load core.wasm from disk.
import { Client } from "./client.js";
import { FlagstoneProvider } from "./openfeature.js";

export { Client, FlagstoneProvider };
export default Client;
