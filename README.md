# Flagstone

Truly simple self-hosted feature flags. Single Go-WASM-evaluated, OpenFeature-compliant binary, no Java, no analytics suite required.

## Positioning

| Competitor   | Pain                                          |
|--------------|-----------------------------------------------|
| Unleash      | JVM-heavy ops surface                         |
| Flagsmith    | Free tier limited to one user                 |
| PostHog      | Drags in the full analytics stack             |
| LaunchDarkly | Enterprise pricing, enterprise complexity     |

**Flagstone differentiator:** smallest / simplest. One Rust binary, SQLite by default, MySQL/Postgres optional, sub-10ms cold-start evaluation. Optional ConfigCat-style $19/mo flat cloud tier later.

## Stack

- **Backend:** Rust (axum + sqlx + tokio). Single binary that embeds the React UI in production and reverse-proxies Vite in development. Same port for API and UI.
- **Frontend:** React 18 in pure JavaScript (no TypeScript), Vite, Tailwind, shadcn/ui (blue theme).
- **Database:** SQLite (default), Postgres, MySQL — selected via `DATABASE_URL`.
- **Evaluation engine:** Go-authored evaluator compiled to WASM. Reused by:
  - Backend (wasmtime crate, server-side eval).
  - Browser JS SDK (native WASM).
  - Python / Java / Rust SDKs (wasmtime bindings).
  - Go SDK (native Go, same source).
- **Auth:** bootstrap admin password printed to logs on first start (Jenkins-style). Password + username login, then user management. OAuth deferred.
- **Spec compliance:** OpenFeature provider interface for every SDK so consumers can swap providers later.

## Layout

```
flagstone/
├── backend/              # Rust binary
├── frontend/             # React + Vite + shadcn
├── sdks/
│   ├── core-go/          # Go evaluator → WASM (single source of truth)
│   ├── js/               # Browser/Node SDK loading core.wasm
│   ├── python/           # Python SDK via wasmtime
│   ├── java/             # Java SDK via chicory/wasmtime
│   ├── rust/             # Rust SDK via wasmtime
│   └── go/               # Native Go SDK (same source as core-go)
├── tests/
│   ├── e2e/              # Playwright
│   └── api/              # API integration tests
├── scripts/
└── docs/
```

## Quickstart (when built)

```bash
cd backend && cargo run
# → opens http://localhost:8080
# → first run prints: "Bootstrap admin password: xxxxxxxx"
```
