# Flagpath

Flagpath is a small, self-hosted feature flag platform for teams that want
LaunchDarkly-style control without enterprise complexity, a JVM service, or an
analytics suite attached to every flag decision.

It ships as a Rust backend with an embedded React dashboard, SQLite by default,
Postgres and MySQL support, OpenFeature-oriented SDKs, local SDK evaluation, and
a blue shadcn/ui dashboard built for day-to-day flag operations.

## Run With Docker

Use Docker Compose v2 on Linux AMD64 or ARM64, including Docker Desktop.
The image is private. Sign in to GHCR with your GitHub username and a
[classic token with only `read:packages`](https://github.com/settings/tokens/new?scopes=read:packages)
at Docker's password prompt. Your account needs access to the package.

```bash
docker login ghcr.io -u YOUR_GITHUB_USERNAME
docker compose -p flagpath up -d --wait
docker compose -p flagpath exec flagpath cat /data/bootstrap-password
```

Run these commands from the directory containing the
[release's compose.yaml](https://github.com/saikiranreddyuppula/flagpath/releases/download/v0.1.0/compose.yaml).
Open [the dashboard](http://localhost:8080), sign in as `admin@flagpath.local`,
and change the generated password. Then remove the initial password file.

```bash
docker compose -p flagpath exec flagpath rm /data/bootstrap-password
```

The named volume persists across container replacement. Avoid `down -v` on a
deployment. See the [Docker guide](docs/DOCKER.md) for `docker run`, HTTPS,
storage, backups, upgrades, rollback, and release verification.

## Why Flagpath

Existing products are powerful, but they can be heavy for small teams:

| Product | Common pain |
| --- | --- |
| Unleash | JVM-heavy operations surface |
| Flagsmith | Hosted free tier constraints |
| PostHog | Feature flags are tied to a larger analytics stack |
| LaunchDarkly | Enterprise pricing and enterprise workflow weight |

Flagpath's target is the opposite: smallest useful system, clear operations,
fast local evaluation, and a dashboard that stays focused on flags.

## Highlights

- One Rust service for API and dashboard.
- React 18 dashboard in plain JavaScript, Vite, Tailwind, and shadcn/ui.
- SQLite by default, with Postgres and MySQL selected by `DATABASE_URL`.
- First login requires a password change. Docker writes the initial password
  to a private file. Local development prints it once.
- Global RBAC with built-in `admin`, `editor`, and `viewer` roles plus custom
  roles.
- Users can be invited, assigned roles, activated, and deactivated. Users are
  not hard-deleted.
- Scoped API keys for SDK-only access or broader machine access.
- Boolean and multivariate flags: `bool`, `string`, `number`, and `json`.
- Per-environment flag state, kill switches, default overrides, targeting rules,
  targeted users, segments, prerequisites, and percentage rollouts.
- Scheduled rollouts, approval workflow, pending-change inbox, and audit log.
- Webhooks with delivery tracking.
- Exposure events, analytics screens, experiments, stale-flag detection, and
  dependency graph views.
- SDK configuration endpoint with ETag and gzip support.
- Server-side evaluation endpoint plus local SDK evaluation.
- SDKs for Go, JavaScript, Python, Java, and Rust.
- OpenFeature provider support across SDKs.
- Global command palette search and SDK snippet drawer in the dashboard.

## Repository Layout

```text
flagpath/
|-- backend/              # Rust axum/sqlx service and migrations
|-- frontend/             # React + Vite + Tailwind + shadcn/ui dashboard
|-- sdks/
|   |-- core-go/          # Canonical evaluator source and core.wasm build
|   |-- go/               # Native Go SDK
|   |-- js/               # Browser/Node JavaScript SDK
|   |-- python/           # Python SDK
|   |-- java/             # Java SDK
|   `-- rust/             # Rust SDK
|-- tests/
|   |-- api/              # Vitest API integration suite
|   `-- e2e/              # Playwright dashboard suite
|-- scripts/
|   |-- dev.sh            # Single-port development runner
|   `-- build.sh          # Frontend + WASM + release backend build
`-- docs/                 # API, product spec, design, RBAC, research notes
```

## Source Build Requirements

- Rust 1.95 (tested with the committed lockfile)
- Node.js 20+
- npm 10+
- Go 1.22+ for the canonical evaluator and Go SDK
- Optional: TinyGo for smaller WASI-compatible `core.wasm`
- Optional: Postgres 13+ or MySQL 8+ if you do not want SQLite
- Optional: Maven for Java SDK tests
- Optional: Python 3.10+ for Python SDK tests

## Development Quick Start

```bash
git clone https://github.com/saikiranreddyuppula/flagpath.git
cd flagpath
npm --prefix frontend ci
./scripts/dev.sh
```

Open:

```text
http://localhost:8080
```

`scripts/dev.sh` starts Vite on `127.0.0.1:5173`, starts the Rust backend on
`:8080`, and makes the backend reverse-proxy all non-API browser traffic to
Vite. In development and production, you use the same public port: `8080`.

On the first boot, the backend creates the bootstrap admin and prints a password
once:

```text
Bootstrap admin password: <generated-password>
Username: admin@flagpath.local
```

Log in as `admin@flagpath.local`, then change the password when prompted.

## Production Build

Build the dashboard, evaluator artifact, and release backend:

```bash
./scripts/build.sh
```

Run the release binary:

```bash
BIND_ADDR=127.0.0.1:8080 \
BOOTSTRAP_PASSWORD_FILE=./bootstrap-password \
DATABASE_URL="sqlite://flagpath.db?mode=rwc" \
./backend/target/release/flagpath
```

The release binary embeds the dashboard and all three sets of SQL migrations.
Keep the working directory persistent and private. Read `./bootstrap-password`
once and remove it after changing the password.

## Database Configuration

Flagpath chooses the database driver from `DATABASE_URL`.

### SQLite

SQLite is the default and needs no external service:

```bash
DATABASE_URL="sqlite://flagpath.db?mode=rwc" ./scripts/dev.sh
```

### Postgres

Create a database, then run Flagpath with a Postgres URL:

```bash
createdb flagpath
DATABASE_URL="postgres://flagpath:flagpath@localhost:5432/flagpath" ./scripts/dev.sh
```

### MySQL

Create a database, then run Flagpath with a MySQL URL:

```bash
mysql -e "CREATE DATABASE flagpath CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
DATABASE_URL="mysql://flagpath:flagpath@localhost:3306/flagpath" ./scripts/dev.sh
```

Migrations are run automatically on startup.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:8080` | HTTP bind address for API and dashboard |
| `DATABASE_URL` | `sqlite://flagpath.db?mode=rwc` | SQLite, Postgres, or MySQL connection string |
| `JWT_SECRET` | generated in `.flagpath-jwt-secret` | HS256 JWT signing secret |
| `BOOTSTRAP_PASSWORD_FILE` | unset locally, `/data/bootstrap-password` in Docker | New file for the generated password on first boot. When unset the password is logged once. |
| `JWT_TTL_HOURS` | `24` | Dashboard JWT lifetime |
| `ALLOWED_ORIGINS` | empty | Comma-separated CORS allow-list; empty allows all in current dev-friendly mode |
| `LOG_FORMAT` | `auto` | `auto`, plain text, or JSON-oriented tracing output |
| `RUST_LOG` | `info,sqlx=warn,hyper=warn` | Rust tracing filter |
| `FLAGPATH_DEV` | false | Enables Vite reverse proxy fallback |
| `FLAGPATH_VITE_URL` | `http://127.0.0.1:5173` | Dev dashboard URL proxied by the backend |
| `SDK_RATE_LIMIT_RPS` | `1000` | Per-key SDK route rate limit |
| `SDK_RATE_LIMIT_BURST` | `2000` | Per-key SDK burst capacity |
| `AUDIT_RETENTION_DAYS` | `0` | `0` keeps audit logs forever; positive values prune older logs |
| `TRUST_FORWARDED_FOR` | false | Trust `X-Forwarded-For` / `X-Real-IP` for login throttling behind a trusted proxy |
| `ENABLE_HSTS` | false | Adds HSTS header when serving behind HTTPS |
| `FLAGPATH_STALE_THRESHOLD_DAYS` | backend task default | Stale-flag detection threshold |

For one instance, persist the generated signing key with the database.
If you supply `JWT_SECRET` through a secret manager, keep it stable across restarts.

## Authentication And Users

Dashboard users authenticate with email and password. The backend issues HS256
JWTs and invalidates old tokens when a user changes password.

The first bootstrapped user is:

```text
admin@flagpath.local
```

Admins can manage users from `Settings -> Users`:

- Invite/create users with an initial password.
- Assign one or more roles.
- Activate or deactivate users.
- Prevent hard deletes; deactivated users cannot log in.

Personal profile settings live at `/profile`. Organization-wide settings live
under `/settings`, with Overview, Users, Roles, Teams, and Project Roles pages.

## RBAC

Roles are global and permission strings use:

```text
<resource>:<action>
```

Examples:

```text
flag:read
flag:update
api_key:*
*:read
*:*
pending_change:approve
```

Built-in roles:

| Role | Behavior |
| --- | --- |
| `admin` | Full access via `*:*`; locked and cannot be edited or deleted |
| `editor` | Day-to-day flag, segment, environment, webhook, scheduled rollout, and pending-change work |
| `viewer` | Read-only access via `*:read` |

Custom roles can be created from `Settings -> Roles`, edited in a permission
matrix, assigned to users, and deleted.

## API Keys And Scopes

API keys are project-scoped and returned in plaintext only once, at creation or
rotation time.

Key prefixes:

| Prefix | Kind | Typical use |
| --- | --- | --- |
| `flg_sk_` | server | Server-side SDKs and trusted automation |
| `flg_ck_` | client | Browser/mobile SDKs; only client-visible flags |
| `flg_dk_` | sdk | Back-compat SDK alias |

API keys can carry scopes. SDK-only keys normally use `sdk:read`, which covers
SDK config, evaluation, events, and stream behavior. Broader machine keys can
use the same RBAC-style scopes as dashboard roles, such as `flag:read`,
`flag:update`, `api_key:*`, or `*:*`.

Scopes can be edited from the project API Keys page.

## Feature Flag Model

Flagpath models flags as project-level definitions with per-environment state.

Flag definition:

- Key, name, description, tags, and archive state.
- Type: `bool`, `string`, `number`, or `json`.
- Variants and default variant.
- Client visibility.
- Prerequisite flags.

Per-environment state:

- Enabled/disabled kill switch.
- Default variant override.
- Ordered targeting rules.
- Approval requirement.

Targeting supports:

- Attribute operators such as equality, contains, prefix/suffix, regex, numeric
  comparisons, date comparisons, and semantic-version comparisons.
- Segment membership.
- Targeted user overrides.
- Single-variant rollouts.
- Weighted percentage rollouts with deterministic bucketing.
- Prerequisite short-circuiting with structured evaluation reasons.

## Dashboard Surfaces

The dashboard includes:

- Project overview with recent activity and quick actions.
- Flags list with search, filters, tags, and environment summaries.
- Flag detail with targeting, variants, history, settings, prerequisites,
  scheduled rollout controls, and SDK snippets.
- Segments list and segment editor.
- Environments manager.
- Project API keys with scope editing and one-time reveal.
- Webhooks and delivery history.
- Analytics and exposure activity.
- Experiments and experiment stats.
- Governance views for stale flags and dependency graph.
- Pending changes inbox with approve/reject flow.
- Audit timeline.
- Organization settings overview, users, roles, teams, and project roles.
- Global search command palette.

## SDK Endpoints

All HTTP routes are mounted under `/api/v1`.

SDK routes use API-key auth:

```text
Authorization: Bearer flg_sk_...
```

Important SDK routes:

| Route | Purpose |
| --- | --- |
| `GET /api/v1/sdk/v1/config` | Returns environment ruleset with ETag support |
| `POST /api/v1/sdk/v1/evaluate` | Server-side evaluation for thin clients |
| `POST /api/v1/sdk/v1/events` | Batched exposure/evaluation events |
| `GET /api/v1/sdk/v1/stream` | Server-Sent Events for config change notifications |

Example config request:

```bash
curl -i \
  -H "Authorization: Bearer $FLAGPATH_SDK_KEY" \
  http://localhost:8080/api/v1/sdk/v1/config
```

Example server-side evaluation:

```bash
curl -s \
  -H "Authorization: Bearer $FLAGPATH_SDK_KEY" \
  -H "Content-Type: application/json" \
  -d '{"flag_key":"checkout-v2","context":{"userId":"u_42","plan":"enterprise"}}' \
  http://localhost:8080/api/v1/sdk/v1/evaluate
```

## SDKs

The canonical evaluator lives in `sdks/core-go`. It can run natively in Go and
can be built to `sdks/core-go/dist/core.wasm` for SDK hosts that evaluate via
WASM.

Build the evaluator:

```bash
cd sdks/core-go
make wasm
```

If TinyGo is installed, the build emits a smaller WASI-oriented module. Without
TinyGo, the Makefile falls back to Go's `GOOS=js GOARCH=wasm` output.

SDKs:

| SDK | Directory | Notes |
| --- | --- | --- |
| Go | `sdks/go` | Native Go evaluator and OpenFeature-compatible provider |
| JavaScript | `sdks/js` | Browser and Node clients; loads `core.wasm` |
| Python | `sdks/python` | Loads `core.wasm`; optional OpenFeature integration |
| Java | `sdks/java` | Uses Chicory for pure-Java WASM hosting; OpenFeature provider |
| Rust | `sdks/rust` | Uses wasmtime; optional `openfeature` Cargo feature |

Each SDK exposes typed variation helpers and a full evaluation result with a
structured reason:

```json
{
  "kind": "TARGETING_MATCH",
  "rule_id": "rule-1",
  "prerequisite_flag": null,
  "prerequisite_variant": null,
  "error_code": null
}
```

Common reason kinds include `TARGETING_MATCH`, `FALLTHROUGH`, `DISABLED`,
`ARCHIVED`, `PREREQUISITE_FAILED`, `PREREQUISITE_CYCLE`, and `ERROR`.

## API Documentation

- [HTTP API contract](docs/API.md)
- [OpenAPI JSON](docs/openapi.json)
- [RBAC and API key scopes](docs/RBAC_SPEC.md)
- [Product specification](docs/SPEC.md)
- [Design notes](docs/DESIGN.md)
- [Architectural decisions](docs/DECISIONS.md)

The OpenAPI document is served by the backend through the API router as well as
being committed under `docs/openapi.json`. When the server is running, open
`http://localhost:8080/api/v1/docs` for Swagger UI.

## Testing

Backend:

```bash
cargo check --manifest-path backend/Cargo.toml
cargo test --manifest-path backend/Cargo.toml
```

Frontend:

```bash
npm --prefix frontend ci
npm --prefix frontend run build
npm --prefix frontend run lint
```

API integration tests:

```bash
cd tests/api
npm ci
npm test
```

Playwright e2e tests:

```bash
cd tests/e2e
npm ci
npm test
```

SDK tests:

```bash
cd sdks/core-go && go test ./...
cd sdks/go && go test ./...
cd sdks/js && npm ci && npm test
cd sdks/python && python3 -m pytest -q
cd sdks/java && mvn -q -DskipITs test
cd sdks/rust && cargo test
cd sdks/rust && cargo test --features openfeature
```

Some SDK tests skip WASM-hosted evaluation when `sdks/core-go/dist/core.wasm`
has not been built.

## Development Notes

- The frontend is intentionally JavaScript-only. Do not add TypeScript files to
  `frontend/`.
- The app is single-port by design. In development, browse to `:8080`, not the
  Vite port.
- Dashboard routes are JWT-authenticated except login and health.
- SDK routes are API-key-authenticated and rate-limited per key.
- Non-2xx API errors use a stable JSON envelope:

```json
{
  "error": "validation_failed",
  "message": "Human readable message",
  "details": {}
}
```

- The dashboard maps common error codes to user-friendly inline messages and
  toasts.
- Flags currently support archiving through the dashboard/API. Archived flags
  are hidden from default lists and SDK config responses.

## Troubleshooting

### Port 8080 is already in use

Set a different bind address:

```bash
BIND_ADDR=127.0.0.1:8090 ./scripts/dev.sh
```

### The production page says the dashboard bundle is missing

Build the frontend before the release backend:

```bash
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --manifest-path backend/Cargo.toml --release
```

### No bootstrap password appears

The bootstrap password is generated only when there are no users. In Docker
check `/data/bootstrap-password` on the first boot. If the instance already has
users, use the existing account or ask another admin for a password reset.

### Login rate limits behave oddly behind a proxy

Only enable forwarded IP parsing when your proxy strips client-supplied
forwarding headers:

```bash
TRUST_FORWARDED_FOR=true ./backend/target/release/flagpath
```

## Status

Flagpath is an active early implementation. The current repository contains the
core server, dashboard, migrations for SQLite/Postgres/MySQL, SDKs, and
integration tests. OAuth/SSO, managed cloud packaging, and hardened deployment
artifacts are intentionally deferred.
