/**
 * Pure-data registry of SDK snippets. Each language entry has:
 *   - id, label
 *   - install:  one-line install command (string).
 *   - render({ flagKey, environmentKey }) -> source string, 5–8 lines.
 *
 * Snippets reference `FLAGSTONE_SDK_KEY` from env; the call shape is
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
        install: 'npm i @flagstone/sdk-js',
        template: `import { FlagstoneClient } from '@flagstone/sdk-js';

const client = new FlagstoneClient({
  sdkKey: process.env.FLAGSTONE_SDK_KEY,
  environment: '{{environmentKey}}',
});
await client.ready();
const value = client.getValue('{{flagKey}}', { userId });`,
      },
      {
        id: 'browser',
        label: 'Browser',
        install: 'npm i @flagstone/sdk-js',
        template: `import { FlagstoneClient } from '@flagstone/sdk-js/browser';

const client = new FlagstoneClient({
  sdkKey: import.meta.env.VITE_FLAGSTONE_SDK_KEY,
  environment: '{{environmentKey}}',
});
await client.ready();
const value = client.getValue('{{flagKey}}', { userId });`,
      },
    ],
  },
  {
    id: 'python',
    label: 'Python',
    install: 'pip install flagstone',
    template: `import os
from flagstone import Client

client = Client(
    sdk_key=os.environ["FLAGSTONE_SDK_KEY"],
    environment="{{environmentKey}}",
)
value = client.get_value("{{flagKey}}", context={"userId": user_id})`,
  },
  {
    id: 'go',
    label: 'Go',
    install: 'go get github.com/flagstone/sdk-go',
    template: `import "github.com/flagstone/sdk-go"

client := flagstone.New(flagstone.Config{
    SDKKey:      os.Getenv("FLAGSTONE_SDK_KEY"),
    Environment: "{{environmentKey}}",
})
value, _ := client.GetValue(ctx, "{{flagKey}}", flagstone.Context{
    "userId": userID,
})`,
  },
  {
    id: 'rust',
    label: 'Rust',
    install: 'cargo add flagstone',
    template: `use flagstone::{Client, Config};

let client = Client::new(Config {
    sdk_key: std::env::var("FLAGSTONE_SDK_KEY")?,
    environment: "{{environmentKey}}".into(),
});
let value = client.get_value("{{flagKey}}", &context).await?;`,
  },
  {
    id: 'java',
    label: 'Java',
    install: 'implementation "com.flagstone:sdk-java:1.0.0"',
    template: `import com.flagstone.FlagstoneClient;

FlagstoneClient client = FlagstoneClient.builder()
    .sdkKey(System.getenv("FLAGSTONE_SDK_KEY"))
    .environment("{{environmentKey}}")
    .build();
Object value = client.getValue("{{flagKey}}", Map.of("userId", userId));`,
  },
  {
    id: 'curl',
    label: 'curl',
    install: '# uses the eval REST endpoint — no SDK install required',
    template: `curl -X POST "$FLAGSTONE_HOST/api/v1/eval" \\
  -H "Authorization: Bearer $FLAGSTONE_SDK_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "flag_key": "{{flagKey}}",
    "environment": "{{environmentKey}}",
    "context": { "userId": "<user-id>" }
  }'`,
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
