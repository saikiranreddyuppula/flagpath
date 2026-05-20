# Flagstone — Locked Decisions

Resolves the open questions left by the PM and Researcher agents. Build agents must follow these.

## Roles & permissions
- **`admin`** — full access (project CRUD, user management, env CRUD, all settings, approvals).
- **`member`** — can create projects (yes, members may), can edit flags they're allowed to in their projects, cannot manage users or roles. Member-created projects auto-grant the creator admin role on that project (project-scoped admin in v2; flat for v1 — every member is admin on every project they can see).

For MVP, **roles are flat global**: `admin` or `member`. Project-scoped permissions are out of scope; ship a TODO comment in `models/user.rs` noting the v2 plan.

## Audit retention
- Default **forever**. Configurable via `AUDIT_RETENTION_DAYS` env var (`0` or unset = forever, any positive integer = days). A nightly task (`tokio::spawn` interval) prunes rows older than the cutoff.

## Webhook events
- MVP set fixed at: `flag.toggled`, `flag.targeting_updated`, `flag.created`, `flag.deleted`, `scheduled_rollout.fired`, `pending_change.requested`, `pending_change.approved`, `pending_change.rejected`.
- 8 events. Webhook subscription model takes an array of event names plus a target URL and an HMAC signing secret.

## SDK rate limits
- Default **1000 RPS / 2000 burst per API key** on `/api/v1/sdk/v1/*`. Configurable via `SDK_RATE_LIMIT_RPS` / `SDK_RATE_LIMIT_BURST` env vars. Use the `governor` crate keyed by API key id.

## Researcher's flagged "must-have" items — final dispositions

| # | Item                                              | Disposition                                                                                                                                              |
|---|---------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1 | Required change reason on every flag PATCH        | **Adopt** — `change_reason: Option<String>` on every PATCH that mutates flag state. Stored in `audit_log.payload.change_reason`. UI shows a required textarea before save when the change touches targeting or toggle.|
| 2 | Per-flag eval counters / "last evaluated" per env | **Adopt** — table `flag_eval_stats(flag_id, environment_id, day, count, last_evaluated_at)`. SDK sends batched `POST /api/v1/sdk/v1/events` with eval pings; server aggregates daily.|
| 3 | Flag tags + tag filter                            | **Adopt** — `Flag.tags: Vec<String>` (jsonb). Tag chips in flag list; filter dropdown.                                                                   |
| 4 | First-class identity overrides per env in UI      | **Adopt** — internally still a rule in `FlagState.rules`, but the UI extracts rules with `target_individual: true` into a separate "Targeted users" section above the rule list. Backend just stores them as ordinary rules with that flag.|
| 5 | `pending_changes` table for approval workflow     | **Adopt** — exact schema as the PM's `PendingChange` extension in `docs/SPEC.md` §6.                                                                     |

## Frontend dev/prod port behavior
- Dev: backend on `:8080`. Backend reverse-proxies any non-`/api` request to `http://localhost:5173`. Vite must run with `host: "127.0.0.1"`, `port: 5173`, `strictPort: true`. WebSocket HMR is forwarded too.
- Prod: backend embeds `frontend/dist` via `rust-embed`. SPA fallback to `index.html`.
- The `scripts/dev.sh` helper boots Vite in the background then runs `cargo run` — user only ever points their browser at `http://localhost:8080`.

## Database default
- Default `DATABASE_URL=sqlite://flagstone.db?mode=rwc`. Migrations directory chosen at runtime based on URL scheme: `migrations/sqlite/`, `migrations/postgres/`, `migrations/mysql/`. Use `sqlx::migrate::Migrator::new(Path)` per-driver.

## Auth tokens
- JWT HS256, 24h TTL, refresh by re-login. Secret = `JWT_SECRET` env (auto-generated and persisted to `.flagstone-jwt-secret` if unset; logged warning).
- API keys: prefix `flg_sk_` (server), `flg_ck_` (client/SDK), `flg_pk_` (publishable client). Stored as Argon2 hash; only prefix + first 4 chars after prefix shown in UI after creation. Show full key once on creation.

## Bootstrap password
- 16-char URL-safe random (a-zA-Z0-9). Logged at INFO once: `Bootstrap admin password: <pwd>`. Created user: email `admin@flagstone.local`, role `admin`, `must_change_password=true`. After first login the user is forced to /settings/profile to change.

## Tech versions (pin)
- Rust: edition 2021, MSRV 1.77.
- Node: 20.x.
- Go: 1.22.
- React: 18.3.x.
- Vite: 5.x.
- Tailwind: 3.4.x.
- shadcn/ui: latest.
- axum: 0.7.x.
- sqlx: 0.8.x.
- wasmtime: 23.x (or latest stable that builds on macOS arm64).
