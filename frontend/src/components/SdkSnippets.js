/**
 * Pure-data registry of SDK snippets. Each language entry has:
 *   - id, label
 *   - install:  one-line install command (string).
 *   - render({ flagKey, environmentKey }) -> source string, 5–8 lines.
 *
 * Snippets reference `FLAGPATH_SDK_KEY` from env; the call shape is
 * intentionally identical across languages so users can compare easily.
 *
 * JavaScript entries split into two tabs internally (Node/browser); we expose
 * them as a single language called "JavaScript" with a `tabs` field — the
 * drawer renders sub-tabs when a language has tabs.
 */

const sub = (template, vars) =>
  Object.entries(vars).reduce(
    (acc, [k, v]) => acc.replaceAll(`{{${k}}}`, String(v ?? '')),
    template,
  );

export const LANGUAGES = [
  {
    id: 'javascript',
    label: 'JavaScript',
    tabs: [
      {
        id: 'node',
        label: 'Node.js',
        install: 'npm i @flagpath/sdk',
        template: `import { Client } from '@flagpath/sdk/node';

const client = new Client({
  apiKey: process.env.FLAGPATH_SDK_KEY, // scoped to {{environmentKey}}
  wasmPath: './node_modules/@flagpath/sdk/dist/core.wasm',
});
await client.start();
const value = client.bool_variation('{{flagKey}}', { userId }, false);`,
      },
      {
        id: 'browser',
        label: 'Browser',
        install: 'npm i @flagpath/sdk',
        template: `import { Client } from '@flagpath/sdk/browser';

const client = new Client({
  apiKey: import.meta.env.VITE_FLAGPATH_SDK_KEY, // scoped to {{environmentKey}}
  wasmUrl: '/core.wasm',
});
await client.start();
const value = client.bool_variation('{{flagKey}}', { userId }, false);`,
      },
    ],
  },
  {
    id: 'python',
    label: 'Python',
    install: 'pip install flagpath',
    template: `import os
from flagpath import Client

client = Client(
    api_key=os.environ["FLAGPATH_SDK_KEY"],  # scoped to {{environmentKey}}
    wasm_path="./core.wasm",
)
client.start()
value = client.bool_variation("{{flagKey}}", {"userId": user_id}, default=False)`,
  },
  {
    id: 'go',
    label: 'Go',
    install: 'go get github.com/saikiranreddyuppula/flagpath/sdks/go',
    template: `import (
    "context"
    flagpath "github.com/saikiranreddyuppula/flagpath/sdks/go"
)

client := flagpath.NewClient(flagpath.Options{
    APIKey:  os.Getenv("FLAGPATH_SDK_KEY"), // scoped to {{environmentKey}}
    BaseURL: "http://localhost:8080",
})
_ = client.Start(context.Background())
value := client.BoolVariation("{{flagKey}}", flagpath.EvalContext{"userId": userID}, false)`,
  },
  {
    id: 'rust',
    label: 'Rust',
    install: 'cargo add flagpath-sdk serde_json',
    template: `use flagpath_sdk::{Client, ClientOptions, EvalContext};
use serde_json::json;

let client = Client::new(ClientOptions::new(std::env::var("FLAGPATH_SDK_KEY")?))?;
client.start()?;
let mut context: EvalContext = Default::default();
context.insert("userId".into(), json!(user_id)); // key scoped to {{environmentKey}}
let value = client.bool_variation("{{flagKey}}", &context, false);`,
  },
  {
    id: 'java',
    label: 'Java',
    install: 'implementation "dev.flagpath:flagpath-sdk:0.1.0"',
    template: `import dev.flagpath.sdk.Client;
import java.nio.file.Path;
import java.util.Map;

Client.Options opts = new Client.Options();
opts.apiKey = System.getenv("FLAGPATH_SDK_KEY"); // scoped to {{environmentKey}}
opts.wasmPath = Path.of("./core.wasm");
try (Client client = new Client(opts)) { client.start(); boolean value = client.boolVariation("{{flagKey}}", Map.of("userId", userId), false); }`,
  },
  {
    id: 'curl',
    label: 'curl',
    install: '# uses the eval REST endpoint — no SDK install required',
    template: `curl -s \\
  -H "Authorization: Bearer $FLAGPATH_SDK_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "flag_key": "{{flagKey}}",
    "context": { "userId": "<user-id>" }
  }' \\
  http://localhost:8080/api/v1/sdk/v1/evaluate`,
  },
];

export function findLanguage(id) {
  return LANGUAGES.find((l) => l.id === id) || LANGUAGES[0];
}

/**
 * Build the rendered snippet for a language (and optional sub-tab).
 * Returns `{ install, code }`.
 */
export function renderSnippet({ language, tabId, flagKey, environmentKey }) {
  const lang = findLanguage(language);
  const vars = { flagKey: flagKey || '<flag-key>', environmentKey: environmentKey || 'production' };
  if (lang.tabs) {
    const tab = lang.tabs.find((t) => t.id === tabId) || lang.tabs[0];
    return { install: tab.install, code: sub(tab.template, vars) };
  }
  return { install: lang.install, code: sub(lang.template, vars) };
}
