// Default export points at the browser-friendly entry. Node consumers should
// import from "@flagpath/sdk/node".
import { Client } from "./client.js";
import { FlagpathProvider } from "./openfeature.js";
import { FlagpathStream } from "./stream.js";

export { Client, FlagpathProvider, FlagpathStream };
export default Client;
