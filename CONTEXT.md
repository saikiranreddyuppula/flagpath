# Flagstone — Shared Build Context

> **Read this first if you are a subagent working on Flagstone.** This note pins the architectural decisions every agent must respect so independent work converges. The detailed specs live in [docs/RESEARCH.md](docs/RESEARCH.md), [docs/SPEC.md](docs/SPEC.md), [docs/DESIGN.md](docs/DESIGN.md), and [docs/API.md](docs/API.md).

## Non-negotiable choices

1. **Backend is Rust** (axum 0.7 + sqlx 0.8 + tokio + tower). One binary. No microservices.
2. **Frontend is pure JavaScript React** (Vite + JSX). **No TypeScript.** No `.ts` or `.tsx` files anywhere in `frontend/`.
3. **shadcn/ui** for components. Tailwind 3. Theme is blue (slate/blue palette via shadcn theme tokens).
4. **Single port in dev and prod.** Backend listens on `:8080`. In prod, UI is embedded via `rust-embed`. In dev, backend reverse-proxies non-API requests to a child Vite process on `:5173`. User only ever hits `:8080`.
5. **Database via sqlx::Any** (or feature-gated drivers) supporting:
   - `sqlite://flagstone.db` (default)
   - `postgres://...`
   - `mysql://...`
   The `DATABASE_URL` env var picks. Migrations live in `backend/migrations/{sqlite,postgres,mysql}/` and are run on boot.
6. **Auth bootstrap:** on first start, if no users exist, generate a 16-char random password, log `"Bootstrap admin password: <pwd>"` once at INFO level, and store the corresponding bcrypt hash for username `admin`. After first login, admin must change the password and may invite users.
7. **Evaluation engine** lives in `sdks/core-go/` and compiles to:
   - `core.wasm` (consumed by browser JS SDK, Python SDK, Java SDK, Rust SDK, and the Rust backend via wasmtime).
   - native Go (consumed by the Go SDK).
   This means the deterministic evaluation algorithm has exactly **one** source of truth.
8. **OpenFeature compliance.** Every SDK exposes an OpenFeature provider so it slots into existing OpenFeature instrumentation.
9. **Edge evaluation = client-side (SDK) evaluation.** Server returns the *ruleset* over `/api/v1/sdk/config` (cached + ETag); the SDK evaluates locally in WASM. There is also a `/api/v1/sdk/evaluate` server-side eval endpoint for thin clients.

## API contract (high level)

Routes mounted under `/api/v1`:

```
POST   /auth/login                 → { token }
POST   /auth/logout
POST   /auth/change-password
GET    /auth/me

GET    /projects                   list
POST   /projects                   create
GET    /projects/:id
PATCH  /projects/:id
DELETE /projects/:id

GET    /projects/:id/environments
POST   /projects/:id/environments
PATCH  /environments/:id
DELETE /environments/:id

GET    /projects/:id/flags
POST   /projects/:id/flags
GET    /flags/:id
PATCH  /flags/:id
DELETE /flags/:id
POST   /flags/:id/toggle           env-scoped on/off
PATCH  /flags/:id/targeting        env-scoped rules

GET    /projects/:id/segments
POST   /projects/:id/segments
PATCH  /segments/:id
DELETE /segments/:id

GET    /projects/:id/api-keys
POST   /projects/:id/api-keys
DELETE /api-keys/:id

GET    /audit                      paginated audit log
GET    /users                      admin-only
POST   /users                      admin-only invite

# SDK (server- or client-side):
GET    /sdk/v1/config              SDK key in header → ruleset (ETag, gzip)
POST   /sdk/v1/evaluate            { flagKey, context } → variant + reason
```

JWT (HS256) for the dashboard, opaque API key (`flg_sk_...` or `flg_ck_...`) for SDKs.

## Data model (canonical)

```
User       (id, email, password_hash, role[admin|member], created_at, last_login_at)
Project    (id, key, name, description, created_at)
Environment(id, project_id, key[dev|staging|prod|...], name, color)
Flag       (id, project_id, key, name, description, kind[bool|string|number|json],
            variants(jsonb), default_variant, archived, created_at, updated_at)
FlagState  (flag_id, environment_id, enabled, default_variant_override,
            rules(jsonb), updated_at)              -- per-env state, "rules" is the ordered targeting list
Segment    (id, project_id, key, name, conditions(jsonb))
ApiKey     (id, project_id, environment_id, kind[server|client|sdk], key_hash, prefix, name, created_at, last_used_at)
AuditLog   (id, actor_user_id, action, resource_type, resource_id, payload(jsonb), created_at)
```

Targeting `rules` shape:
```json
[
  { "id":"r1", "description":"...", "conditions":[
      {"attribute":"plan","op":"in","values":["enterprise","pro"]},
      {"attribute":"email","op":"endsWith","values":["@acme.com"]}
    ],
    "rollout":{"variant":"on"}                      // OR
    "rollout":{"weights":{"on":50,"off":50}, "bucketBy":"userId"}
  }
]
```

Bucketing = MurmurHash3 of `flagKey + ":" + bucketBy` mod 10000, compared to cumulative variant weights × 100. The same algorithm in Go (native + WASM) and used server-side via wasmtime.

## Feature scope (MVP target — every market-product feature)

Boolean & multivariate flags · per-env state · segments · percentage rollouts · prerequisite flags · scheduled rollouts · kill switch · approval workflow (toggle protection) · API keys (server / client / sdk) · audit log · user roles (admin/member) · projects · environments · webhooks · OpenFeature compliance · SDK config endpoint with ETag · server- and client-side eval · dashboard with flag list, flag detail, segment editor, env switcher, audit timeline, settings.

## Conventions

- All new files in `frontend/` use `.jsx` / `.js`. Run `pnpm` (preferred) or `npm`. Lockfile committed.
- All Rust code formatted with `cargo fmt`, lints clean with `cargo clippy --all-targets`.
- All Go code `gofmt`'d.
- Migrations are idempotent and named `NNNN_description.sql`.
- Don't add features beyond what's in the SPEC; don't add comments that just describe the code.
- The frontend lives at the repo root of `frontend/`. The backend lives at `backend/`. **Do not** create cross-cutting top-level files unless asked.
- All subagents must keep their final message under 300 words. Detailed output goes in files, not the chat.
