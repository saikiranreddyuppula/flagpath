// Default export points at the browser-friendly entry. Node consumers should
// import from "@flagstone/sdk/node".
import { Client } from "./client.js";
import { FlagstoneProvider } from "./openfeature.js";
import { FlagstoneStream } from "./stream.js";

export { Client, FlagstoneProvider, FlagstoneStream };
export default Client;
