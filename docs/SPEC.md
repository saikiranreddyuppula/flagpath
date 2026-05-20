# Flagstone — Product Specification

> Authoritative product spec for MVP. Build agents copy shapes verbatim; UAT verifies against the feature checklist line-by-line. Conforms to `CONTEXT.md` (data model + route list). Any extension is documented at the bottom.

---

## 1. Personas & jobs

### 1.1 DevOps / Platform Lead — "Dana"
- **Context:** runs the Flagstone instance, owns reliability, manages who has access.
- **Jobs:**
  - Deploy the binary on a small VM with SQLite (or point at the company Postgres) and have it running in under 5 minutes.
  - Provision projects, environments, and SDK keys for application teams.
  - Invite developers, set roles, rotate keys, audit changes.
  - Trust that flag evaluation will not become a runtime bottleneck.
- **Success looks like:** zero pages from Flagstone in the first quarter; ops surface is "one binary + one DB".

### 1.2 Application Engineer — "Eli"
- **Context:** writes services in Go/Rust/JS/Python/Java; consumes flags via the SDK.
- **Jobs:**
  - Wrap a code path in `client.boolVariation("checkout-v2", ctx, false)` without thinking about transport, caching, or fallbacks.
  - Test changes locally against `dev` env, promote to `staging` and `prod`.
  - Ship behind a kill switch and turn it off instantly when paged.
  - Use a local SDK fallback when Flagstone is unreachable.
- **Success looks like:** evaluation latency invisible (< 1ms from in-process WASM); SDK API matches OpenFeature so swapping providers is mechanical.

### 1.3 PM / Growth — "Priya"
- **Context:** non-engineer who launches features, runs gradual rollouts, configures targeting.
- **Jobs:**
  - Toggle a flag on for the `enterprise` segment without writing code.
  - Schedule a 0% → 25% → 100% rollout over a week.
  - Read the audit log to see who changed what, and revert if needed.
  - Require an approver before a flag flips in `prod`.
- **Success looks like:** can ship a controlled rollout end-to-end without filing an engineering ticket; is never able to brick prod by mistake (approval workflow + audit log).

---

## 2. User stories

Each story uses the canonical form **"As a `<role>`, I want `<goal>`, so that `<reason>`."** with Given/When/Then acceptance criteria. Roles: `admin`, `member`, `engineer` (member writing code, identical perms to `member`), `pm` (member). Roles map to the two-tier system in `CONTEXT.md` (`admin | member`); persona is editorial.

### 2.1 Authentication

**S-AUTH-1 — Bootstrap login**
*As an admin, I want to receive a one-time bootstrap password in the server logs, so that I can sign in on first install without a separate setup flow.*
- Given an empty database and the binary is started for the first time
- When the server boots
- Then exactly one INFO log line is emitted matching `Bootstrap admin password: <16-char alnum>` and a single user `admin@local` with role `admin` is created with that password's bcrypt hash.

**S-AUTH-2 — Login**
*As any user, I want to sign in with email + password, so that I can access the dashboard.*
- Given a registered user with credentials `(email, password)`
- When `POST /api/v1/auth/login` is called with that payload
- Then the response is `200 { "token": "<jwt>", "user": {...} }`; the JWT is HS256, expires in 24h, and contains `sub`, `role`, `iat`, `exp`.
- And given wrong credentials, the response is `401 { "error": "invalid_credentials" }`; the request is rate-limited (5 failures per 5 minutes per IP+email → `429`).

**S-AUTH-3 — Forced password change after bootstrap**
*As the bootstrap admin, I want to be required to change the bootstrap password on first login, so that the printed credential is invalidated.*
- Given the user `admin@local` has never changed their password
- When they log in
- Then `auth/me` returns `must_change_password: true` and any non-`auth` route returns `403 { "error": "password_change_required" }` until the change is made.

**S-AUTH-4 — Change password**
*As any user, I want to change my password, so that I can rotate it after onboarding.*
- Given an authenticated user
- When they `POST /api/v1/auth/change-password { "current": "...", "new": "..." }` with a `new` of length ≥ 12 with at least one letter and one digit
- Then the password is updated, all existing JWTs for that user are invalidated (via `password_version` in the JWT claim), and the response is `204`.

**S-AUTH-5 — Logout**
*As any user, I want to log out, so that my session token can no longer be used.*
- Given an authenticated user with token `T`
- When `POST /api/v1/auth/logout` is called
- Then `T` is added to a server-side denylist until its `exp`; subsequent calls with `T` return `401`.

**S-AUTH-6 — Whoami**
*As any client, I want to fetch the current user, so that the dashboard can hydrate.*
- Given a valid JWT
- When `GET /api/v1/auth/me` is called
- Then the response is `200 { id, email, role, must_change_password, created_at, last_login_at }`.

### 2.2 Users (admin)

**S-USR-1 — List users**
*As an admin, I want to list all users, so that I can audit who has access.*
- Given an admin caller
- When `GET /api/v1/users` is called
- Then the response is `200 { users: [...] }` with `id`, `email`, `role`, `created_at`, `last_login_at`.
- And given a non-admin caller, the response is `403`.

**S-USR-2 — Invite user**
*As an admin, I want to invite a user by email, so that they can join with a password I set.*
- Given an admin caller
- When `POST /api/v1/users { email, role, initial_password }` is called
- Then a user is created with `must_change_password: true` and the response is `201`.
- And given a duplicate email, the response is `409 { "error": "email_taken" }`.

**S-USR-3 — Change role / remove user**
*As an admin, I want to change a user's role or remove them, so that I can manage access lifecycle.*
- Given a user `U` and admin caller
- When `PATCH /api/v1/users/:id { role }` or `DELETE /api/v1/users/:id` is issued
- Then the change is applied and audit-logged; an admin cannot demote/delete the last remaining admin (`409 { "error": "last_admin" }`).

### 2.3 Projects

**S-PRJ-1 — Create project**
*As an admin, I want to create a project, so that I can isolate flags by product.*
- Given an admin caller
- When `POST /api/v1/projects { key, name, description? }` with `key` matching `^[a-z][a-z0-9-]{1,39}$`
- Then a project is created and three default environments are auto-created: `dev` (gray), `staging` (amber), `prod` (red); response is `201` with the project body.
- And given a duplicate `key`, the response is `409 { "error": "project_key_taken" }`.

**S-PRJ-2 — List / read / update / delete**
*As any member, I want to list projects and read project detail; as admin, I want to update or delete.*
- `GET /projects` returns all projects the caller can see (members see all in MVP).
- `GET /projects/:id` returns the project plus a count of flags / environments / segments.
- `PATCH /projects/:id { name?, description? }` updates name/description (admin only); `key` is immutable.
- `DELETE /projects/:id` cascades to environments, flags, segments, api-keys, audit (admin only); response is `204`.

### 2.4 Environments

**S-ENV-1 — Create environment**
*As an admin, I want to create environments per project, so that I can isolate flag state per stage.*
- Given an admin caller and project `P`
- When `POST /api/v1/projects/:id/environments { key, name, color? }` is called with `key` matching `^[a-z][a-z0-9-]{1,39}$`
- Then a new environment row is created; for every existing flag in `P`, a default `FlagState` row is created with `enabled=false`, no rules, no override.
- And duplicate `key` within the project returns `409`.

**S-ENV-2 — List / update / delete**
- `GET /projects/:id/environments` lists all envs for the project.
- `PATCH /environments/:id { name?, color? }` (admin only); `key` is immutable.
- `DELETE /environments/:id` (admin only) cascades `FlagState` and api-keys; the last remaining env in a project cannot be deleted (`409 { "error": "last_environment" }`).

### 2.5 Flags

**S-FLAG-1 — Create boolean flag**
*As an engineer, I want to create a boolean flag, so that I can wrap a code path.*
- Given a member caller and project `P`
- When `POST /api/v1/projects/:id/flags { key, name, description?, kind:"bool", variants:{"on":true,"off":false}, default_variant:"off" }`
- Then a flag is created and a `FlagState` is created in every environment of `P` with `enabled:false`, no rules, default variant `off`; response is `201`.
- And duplicate `key` within the project returns `409 { "error": "flag_key_taken" }`.

**S-FLAG-2 — Create multivariate flag**
*As an engineer, I want to create a multivariate flag, so that I can serve different values per user.*
- Given a member caller
- When `POST .../flags { kind:"string"|"number"|"json", variants:{ "<key>":<value>, ... }, default_variant:"<key>" }`
- Then a flag is created; `default_variant` must be a key in `variants` (`422` otherwise) and at least 2 variants are required (`422 { "error": "min_variants" }`).

**S-FLAG-3 — List flags**
*As any member, I want to list flags in a project, so that I can find one to toggle.*
- `GET /projects/:id/flags?archived=false&search=<q>&env=<env_key>` returns paginated flags. Each row carries the flag plus a `states: { "<env_key>": {enabled, default_variant_override, last_updated} }` summary.

**S-FLAG-4 — Read flag detail**
- `GET /flags/:id` returns the flag plus full `FlagState` for every environment of the parent project.

**S-FLAG-5 — Update flag metadata**
*As a member, I want to rename / re-describe / archive a flag, so that the catalog stays clean.*
- `PATCH /flags/:id { name?, description?, archived?, default_variant?, variants? }`
- Variants may be added freely; renaming or removing a variant is rejected if it is referenced as a `default_variant_override` or in any rule's `rollout` (`409 { "error": "variant_in_use", "details": { "envs": [...], "rules": [...] } }`).

**S-FLAG-6 — Delete flag**
- `DELETE /flags/:id` is hard delete; cascades all `FlagState` rows. Response `204`. Audit-logged.

**S-FLAG-7 — Toggle flag in an environment (kill switch)**
*As any member, I want to flip a flag on/off in one environment, so that I can react instantly.*
- `POST /api/v1/flags/:id/toggle { environment_id, enabled }`
- Single-write, idempotent; response is `200 { state }`. Audit-logged with action `flag.toggle`. SDK config ETag for that env changes.

**S-FLAG-8 — Edit targeting rules**
*As a PM, I want to edit the targeting rules of a flag in one environment, so that I can shape who sees what.*
- `PATCH /flags/:id/targeting { environment_id, rules, default_variant_override? }`
- `rules` must conform to the schema in §6 of `CONTEXT.md`. Server validates: every `attribute` is non-empty, `op` ∈ allowed list, `values` non-empty array, `rollout.variant` exists in flag's variants OR `rollout.weights` keys are all variants and sum to 100. Failures return `422 { "error":"invalid_rules", "details":[{"index":i,"reason":"..."}, ...] }`.

### 2.6 Approval workflow (toggle protection)

**S-APV-1 — Mark environment as protected**
*As an admin, I want to mark an environment as "protected", so that flag changes there require approval.*
- `PATCH /environments/:id { require_approval: true }` (admin only).
- When set, any of `flag.toggle`, `flag.targeting`, `flag.delete` against that env is queued instead of applied.

**S-APV-2 — Submit change request**
*As a member, I want my flag change to enter review, so that an approver can sign off.*
- Given env `E` has `require_approval=true`
- When the user calls a write endpoint that mutates flag state in `E`
- Then the change is recorded as a `PendingChange { id, requested_by, action, payload, status:"pending", created_at }` and the response is `202 { "pending_change_id": "...", "status": "pending" }` instead of applying immediately.

**S-APV-3 — List / approve / reject**
*As an admin (or any user other than the requester), I want to approve or reject pending changes.*
- `GET /api/v1/pending-changes?environment_id=<id>&status=pending` lists.
- `POST /api/v1/pending-changes/:id/approve` applies the change and marks `status:"approved"`. The approver must be different from the requester (`409 { "error":"self_approval" }`).
- `POST /api/v1/pending-changes/:id/reject { reason }` discards.

### 2.7 Segments

**S-SEG-1 — Create segment**
*As a PM, I want to define a reusable user segment, so that I can target it from multiple flags.*
- `POST /api/v1/projects/:id/segments { key, name, description?, conditions }`
- `conditions` is the same shape as a rule's `conditions` array. Returns `201`. Duplicate `key` per project → `409`.

**S-SEG-2 — List / read / update / delete**
- `GET /projects/:id/segments`, `PATCH /segments/:id`, `DELETE /segments/:id`.
- Deleting a segment referenced by any rule (`{"attribute":"segment","op":"in","values":["<seg_key>"]}`) returns `409 { "error": "segment_in_use", "details": { "flags": [...] } }`.

**S-SEG-3 — Reference segment from a rule**
*As a PM, I want to write a rule "user is in segment X", so that targeting stays DRY.*
- A rule condition `{"attribute":"segment","op":"in","values":["enterprise"]}` matches when the evaluation context satisfies the segment's conditions. Evaluator resolves segments at evaluation time using the segments shipped in the same `/sdk/v1/config` payload.

### 2.8 Percentage rollouts

**S-ROL-1 — Set a percentage rollout on a rule**
*As a PM, I want to roll out a flag to 10% of matched users, so that I can gradually ship.*
- A rule's `rollout` may be `{ "weights": {"on": 10, "off": 90}, "bucketBy": "userId" }`. Weights must be non-negative integers summing to exactly 100.
- The evaluator hashes `flagKey + ":" + bucketBy_value` with MurmurHash3, takes mod 10000, and chooses the variant whose cumulative weight × 100 the bucket falls into. Same algorithm in Go (native + WASM).

### 2.9 Prerequisite flags

**S-PRQ-1 — Require another flag to be enabled**
*As an engineer, I want flag A to only serve `on` if flag B is `on`, so that I can compose dependencies.*
- A flag may declare `prerequisites: [{ "flag_key": "B", "variant": "on" }]` at the flag level (project-scoped, env-agnostic). At eval time, prerequisites are evaluated first in the same env; if any fails, the flag short-circuits to its env-level `default_variant_override` (or flag `default_variant` if unset).
- Cycles are rejected at write time (`409 { "error": "prerequisite_cycle", "details": {"path": [...]} }`).

### 2.10 Scheduled rollouts

**S-SCH-1 — Schedule a future toggle/rule change**
*As a PM, I want to schedule "flip flag X to 50% in prod next Monday at 10:00 UTC", so that I can plan launches.*
- `POST /api/v1/scheduled-rollouts { flag_id, environment_id, scheduled_for: "<RFC3339>", action: "toggle"|"targeting", payload: {...} }`
- `scheduled_for` must be ≥ now + 60s. A worker (tokio task) wakes every 30s, applies due rollouts, writes audit, deletes the row, and bumps the SDK config ETag.
- `GET /api/v1/scheduled-rollouts?flag_id=...&environment_id=...` lists; `DELETE /api/v1/scheduled-rollouts/:id` cancels.

### 2.11 SDK keys (API keys)

**S-KEY-1 — Create SDK key**
*As an engineer, I want to mint an SDK key for `prod`, so that my service can fetch its ruleset.*
- `POST /api/v1/projects/:id/api-keys { environment_id, kind: "server"|"client"|"sdk", name }`
- Server generates a 32-byte random key, formats as `flg_sk_<base32>` (server) / `flg_ck_<base32>` (client) / `flg_dk_<base32>` (sdk/general) with a 6-char prefix stored separately and an argon2 hash of the full key. The full key is returned **once** in the response and never again.
- Response: `201 { id, kind, name, prefix, key /* full, plaintext, one-time */, environment_id, created_at }`.

**S-KEY-2 — List / delete / rotate**
- `GET /projects/:id/api-keys` returns `[{ id, kind, name, prefix, environment_id, created_at, last_used_at }]` (no plaintext).
- `DELETE /api-keys/:id` revokes immediately.
- `POST /api-keys/:id/rotate` issues a new key value, returns the new plaintext once, marks the old hash invalid. Existing audit and `last_used_at` are preserved on the row.

**S-KEY-3 — Server vs client vs sdk**
- `kind:"server"` keys may call any `/sdk/v1/*` route and can be used to evaluate any flag.
- `kind:"client"` keys may call `/sdk/v1/config` and `/sdk/v1/evaluate` but only flags with `client_visible: true` appear in the config payload (default: true; flags can be marked `client_visible:false` for server-only secrets).
- `kind:"sdk"` is an alias used for back-compat with OpenFeature SDKs that don't distinguish; treated like `server`.

### 2.12 Webhooks

**S-WHK-1 — Subscribe to events**
*As Dana, I want to be notified in Slack when a prod flag flips, so that we have a paper trail.*
- `POST /api/v1/webhooks { url, events: ["flag.toggle","flag.targeting","flag.created","flag.deleted","scheduled.fired"], secret?, project_id? }`
- Payload posted is `{ "event": "flag.toggle", "occurred_at": "...", "actor": {...}, "resource": {...}, "diff": {...} }`. Signed with HMAC-SHA256 using `secret`, sent in header `X-Flagstone-Signature: sha256=<hex>`.
- Retries with exponential backoff up to 5 attempts (1s, 5s, 30s, 2m, 10m); permanent failure logs and disables the webhook with `last_error`.

**S-WHK-2 — List / update / delete**
- `GET /api/v1/webhooks`, `PATCH /api/v1/webhooks/:id`, `DELETE /api/v1/webhooks/:id` (admin only).

### 2.13 Audit log

**S-AUD-1 — Append-only log**
*As Dana, I want every state-changing action recorded, so that I can audit history.*
- Every write endpoint appends an `AuditLog` row: `{ actor_user_id, action, resource_type, resource_id, payload: {before, after}, created_at }`.
- `GET /api/v1/audit?project_id=&environment_id=&actor_user_id=&action=&from=&to=&cursor=&limit=` returns paginated results sorted by `created_at desc`.

**S-AUD-2 — Read-only**
- Audit rows cannot be edited or deleted via API. There is no `DELETE /audit/:id`. (DB-level GC of rows older than 365 days is configured via `AUDIT_RETENTION_DAYS` env var, default unset = forever.)

### 2.14 SDK endpoints

**S-SDK-1 — Fetch ruleset (`/sdk/v1/config`)**
*As an SDK, I want to fetch the entire evaluable ruleset for one environment, so that I can evaluate locally.*
- `GET /api/v1/sdk/v1/config` with `Authorization: Bearer flg_sk_...` (or `flg_ck_...` / `flg_dk_...`).
- Returns `{ etag, environment, flags: [...], segments: [...], generated_at }`. `flags` includes only the env-relevant `FlagState` merged into the flag definition; `segments` is the full segment set scoped to the project the key belongs to.
- Supports `If-None-Match: <etag>`; matching → `304 Not Modified`. ETag is a SHA256 of the serialized payload, recomputed on any project state change for that env.
- `Accept-Encoding: gzip` honored; payload is gzipped if requested.

**S-SDK-2 — Evaluate one flag (`/sdk/v1/evaluate`)**
*As a thin client, I want to ask the server for a variant, so that I do not need to bundle a WASM evaluator.*
- `POST /api/v1/sdk/v1/evaluate { flag_key, context }` with the same auth headers.
- Returns `{ variant, value, reason: { kind: "TARGETING_MATCH"|"FALLTHROUGH"|"DEFAULT"|"DISABLED"|"PREREQUISITE_FAILED"|"ERROR", rule_id?: "..." }, flag_version }`.
- Server evaluates via the same WASM engine used by SDKs to guarantee identical decisions.

### 2.15 Settings

**S-SET-1 — Personal preferences**
*As any user, I want to update my display name and theme, so that my dashboard feels mine.*
- `PATCH /api/v1/auth/me { name?, theme? }` — `theme` ∈ `{"light","dark","system"}`. Response `200 { user }`.

---

## 3. Feature list (UAT checklist)

The UAT agent verifies each item independently. A feature is "done" when (a) backend route is reachable with the documented contract, (b) frontend exposes a path to do it where applicable, and (c) audit log records the action where applicable.

### Auth & users
- [ ] F-1 Bootstrap admin password printed on first start
- [ ] F-2 Forced password change on first admin login
- [ ] F-3 Email + password login returning JWT
- [ ] F-4 JWT logout (denylist until `exp`)
- [ ] F-5 `GET /auth/me`
- [ ] F-6 Change password (invalidates older JWTs)
- [ ] F-7 Login rate-limit (5 / 5 min / IP+email)
- [ ] F-8 Admin-only user list
- [ ] F-9 Admin-only user invite (with `must_change_password`)
- [ ] F-10 Admin-only role change & user delete (cannot remove last admin)
- [ ] F-11 Two roles: `admin`, `member`

### Projects
- [ ] F-12 Create / list / read / update / delete projects
- [ ] F-13 Project `key` is immutable, slug-validated, unique
- [ ] F-14 Default envs `dev / staging / prod` auto-created on project create
- [ ] F-15 Project delete cascades env, flags, segments, api-keys

### Environments
- [ ] F-16 Create / list / update / delete environments
- [ ] F-17 Environment `key` immutable, slug-validated, unique per project
- [ ] F-18 Color attribute (`#rrggbb` or named token)
- [ ] F-19 Cannot delete the last env of a project
- [ ] F-20 Creating an env back-fills `FlagState` for existing flags

### Flags (boolean & multivariate)
- [ ] F-21 Create boolean flag
- [ ] F-22 Create multivariate flag (`string`, `number`, `json`)
- [ ] F-23 At least 2 variants required
- [ ] F-24 `default_variant` must be a defined variant
- [ ] F-25 List flags w/ env-state summary, `archived` filter, search
- [ ] F-26 Read flag detail with all env states
- [ ] F-27 Patch flag metadata (name, description, archived)
- [ ] F-28 Add / rename / remove variants with in-use protection
- [ ] F-29 Delete flag (cascades `FlagState`)
- [ ] F-30 Per-env toggle (kill switch) idempotent
- [ ] F-31 Per-env `default_variant_override`
- [ ] F-32 `client_visible` flag attribute (default `true`)

### Targeting & segments
- [ ] F-33 Per-env ordered targeting rules
- [ ] F-34 Rule conditions ops: `in`, `notIn`, `equals`, `notEquals`, `contains`, `notContains`, `startsWith`, `endsWith`, `matches` (regex), `gt`, `gte`, `lt`, `lte`, `before`, `after`, `semverGt`, `semverLt`, `semverEq`
- [ ] F-35 Single-variant rollout (`rollout.variant`)
- [ ] F-36 Weighted rollout (`rollout.weights` summing to 100, `rollout.bucketBy`)
- [ ] F-37 MurmurHash3 bucketing (mod 10000) deterministic across Go-native and WASM
- [ ] F-38 Segments: create / list / update / delete
- [ ] F-39 Segment reference op `{attribute:"segment", op:"in", values:[<seg_key>]}`
- [ ] F-40 Segment delete-in-use protection
- [ ] F-41 Server-side rule validation with structured 422 errors

### Prerequisites
- [ ] F-42 Flag-level `prerequisites: [{flag_key, variant}]`
- [ ] F-43 Cycle detection at write (returns 409 with cycle path)
- [ ] F-44 Prerequisite-failed reason at evaluation

### Scheduled rollouts
- [ ] F-45 Create / list / cancel scheduled rollouts
- [ ] F-46 `scheduled_for` ≥ now + 60s
- [ ] F-47 Worker fires within 30s of scheduled time
- [ ] F-48 Scheduled fire writes audit + bumps SDK ETag

### Approval workflow
- [ ] F-49 Per-env `require_approval` toggle (admin)
- [ ] F-50 Mutating writes against protected env return `202` with `pending_change_id`
- [ ] F-51 List pending changes by env / status
- [ ] F-52 Approve (cannot self-approve)
- [ ] F-53 Reject with reason

### API keys
- [ ] F-54 Create key (`server`/`client`/`sdk`), full key returned **once**
- [ ] F-55 Argon2 hash + 6-char prefix stored
- [ ] F-56 List keys (no plaintext, `last_used_at`)
- [ ] F-57 Delete (revoke) key
- [ ] F-58 Rotate key (new plaintext, old hash invalidated)
- [ ] F-59 `client` keys filter to `client_visible: true` flags
- [ ] F-60 `last_used_at` updated on every successful SDK call

### SDK endpoints
- [ ] F-61 `GET /sdk/v1/config` returns ruleset for the key's env
- [ ] F-62 ETag header + `If-None-Match` → 304
- [ ] F-63 gzip when `Accept-Encoding: gzip`
- [ ] F-64 `POST /sdk/v1/evaluate` returns variant + reason + flag_version
- [ ] F-65 Reasons: `TARGETING_MATCH`, `FALLTHROUGH`, `DEFAULT`, `DISABLED`, `PREREQUISITE_FAILED`, `ERROR`
- [ ] F-66 Server-side eval uses the same WASM engine as the SDKs

### Webhooks
- [ ] F-67 Create / list / update / delete webhooks (admin)
- [ ] F-68 Event filter; project filter
- [ ] F-69 HMAC-SHA256 signature header `X-Flagstone-Signature`
- [ ] F-70 Retry policy 1s/5s/30s/2m/10m; auto-disable on permanent failure

### Audit log
- [ ] F-71 Append-only on every write
- [ ] F-72 Filter by project, env, actor, action, time range; cursor pagination
- [ ] F-73 Records `before` / `after` payload diff

### Settings
- [ ] F-74 `PATCH /auth/me` updates display name + theme
- [ ] F-75 Theme persisted server-side per user

### OpenFeature compliance
- [ ] F-76 JS / Python / Java / Rust / Go SDK each expose an OpenFeature `Provider`
- [ ] F-77 Standard methods: `getBooleanValue`, `getStringValue`, `getNumberValue`, `getObjectValue`
- [ ] F-78 Returns OpenFeature `EvaluationDetails` (variant, value, reason, error code)

### Dashboard surfaces
- [ ] F-79 Login page
- [ ] F-80 Project list
- [ ] F-81 Project overview (envs + flag counts)
- [ ] F-82 Flag list with env switcher
- [ ] F-83 Flag detail (per-env state editor, targeting, prerequisites, scheduled rollouts)
- [ ] F-84 Segment list + editor
- [ ] F-85 API keys page (per project)
- [ ] F-86 Audit timeline
- [ ] F-87 Users page (admin)
- [ ] F-88 Settings page (theme, change password)
- [ ] F-89 Pending changes inbox (when approval workflow enabled in any env)

---

## 4. Out of scope (MVP)

- **OAuth / SSO / SAML / OIDC.** Login is email + password only. JWTs are HS256 with a binary-local secret.
- **Experimentation / A-B analytics / metric ingestion.** Flagstone is a flag service, not an analytics service. No event ingestion, no funnel analysis, no goal tracking.
- **Mobile-only SDKs** (iOS Swift, Android Kotlin/Java native). The Java SDK targets the JVM; mobile bindings come post-MVP.
- **Multi-region replication / active-active.** A single writer SQLite/Postgres/MySQL is the MVP topology. HA via Postgres failover is out of scope.
- **Pricing / billing / multi-tenant SaaS plumbing.** Self-hosted only. The optional managed cloud is post-MVP.
- **Per-flag IAM / fine-grained permissions.** Two roles (admin/member); members may write to any project.
- **Custom field schemas on the user context.** Context is an open `map[string]any` validated only by rule conditions at evaluation time.
- **Approval workflow with multi-step approvers / approval groups.** MVP supports single-approver-not-equals-requester.
- **Code references / "where is this flag used in code" scanning.**
- **Flag templates, environment templates.** Defaults are hard-coded.

---

## 5. Non-functional requirements

| Requirement | Target | Notes |
|---|---|---|
| Server-side eval p99 | **< 10 ms** | Measured at the `/sdk/v1/evaluate` endpoint with a warm WASM module on a 4-vCPU VM; assumes the project's ruleset is in the in-memory cache. |
| Cold-start p99 | **< 50 ms** | First eval after process start, including WASM module instantiation. |
| Process startup time | **< 1 s** | Time from `cargo run` / binary exec to listening on `:8080`, with SQLite at default location. |
| Single binary size | **< 50 MB** | Linux x86-64, stripped, including embedded UI assets and the `core.wasm` evaluator. |
| Database support | SQLite (default), Postgres ≥ 13, MySQL ≥ 8 | Selected by `DATABASE_URL`. Migrations live in `backend/migrations/{sqlite,postgres,mysql}/`. |
| Memory footprint at idle | **< 128 MB RSS** | Single project, default cache. |
| SDK config payload size | **< 1 MB** for ≤ 1000 flags | Gzip on the wire. |
| ETag responsiveness | ETag changes within **2 s** of any state-mutating write affecting the env's payload. |
| Concurrent evaluations | ≥ 5,000 RPS / vCPU on `/sdk/v1/evaluate` | Cached ruleset + WASM in-process. |
| Audit log write overhead | **< 2 ms** per mutation | Single insert, async-flushable. |
| OpenFeature compliance | 100% of mandatory provider methods on every SDK | Verified by the OpenFeature compliance test suite per language. |
| Browser compatibility (dashboard) | last 2 versions of Chrome, Firefox, Safari, Edge | Vite default targets. |
| Accessibility | WCAG 2.1 AA on dashboard | shadcn/ui defaults + audited keyboard nav, color contrast. |

---

## 6. Extensions to CONTEXT.md

`CONTEXT.md` defines the canonical data model and route list. The following additions are required to satisfy the MVP feature set above. Build agents should treat these as authoritative additions, not contradictions.

### 6.1 Data model additions

```text
# New columns on existing tables
User.password_version       int    not null default 0     -- bumped on password change to invalidate JWTs
User.must_change_password   bool   not null default false
User.name                   text   nullable
User.theme                  text   not null default 'system'   -- 'light'|'dark'|'system'

Environment.require_approval bool  not null default false

Flag.client_visible          bool  not null default true
Flag.prerequisites           jsonb not null default '[]'        -- [{flag_key, variant}]

ApiKey.last_used_at          timestamptz nullable               -- already implied by CONTEXT, made explicit

# New tables
ScheduledRollout (
  id, flag_id, environment_id, scheduled_for timestamptz,
  action text,                       -- 'toggle' | 'targeting'
  payload jsonb,                     -- depends on action
  created_by_user_id, created_at, fired_at nullable, status text  -- 'pending'|'fired'|'cancelled'
)

PendingChange (
  id, flag_id, environment_id, requested_by_user_id,
  action text,                       -- 'flag.toggle'|'flag.targeting'|'flag.delete'
  payload jsonb,
  status text,                       -- 'pending'|'approved'|'rejected'
  reviewer_user_id nullable, reviewed_at nullable, reject_reason nullable,
  created_at
)

Webhook (
  id, project_id nullable, url, secret nullable,
  events text[],                     -- subset of {flag.toggle, flag.targeting, flag.created, flag.deleted, scheduled.fired}
  enabled bool not null default true,
  last_error text nullable, last_delivered_at timestamptz nullable,
  created_at
)

JwtDenylist (
  jti text primary key, user_id, expires_at timestamptz
)
```

### 6.2 Route additions (mounted under `/api/v1`)

```text
PATCH  /auth/me                              update profile (name, theme)

POST   /api-keys/:id/rotate                  rotate plaintext, return new key once

GET    /scheduled-rollouts                   list (filter: flag_id, environment_id, status)
POST   /scheduled-rollouts                   create
DELETE /scheduled-rollouts/:id               cancel

GET    /pending-changes                      list (filter: environment_id, status)
POST   /pending-changes/:id/approve          apply queued change
POST   /pending-changes/:id/reject           discard queued change

GET    /webhooks                             list
POST   /webhooks                             create
PATCH  /webhooks/:id                         update
DELETE /webhooks/:id                         delete
```

The SDK paths are clarified: the canonical mount is **`/api/v1/sdk/v1/config`** and **`/api/v1/sdk/v1/evaluate`** (the `/sdk/v1` segment in CONTEXT.md is relative to `/api/v1`). SDKs and docs use the full path.

### 6.3 Error envelope (uniform)

All non-2xx responses use:
```json
{ "error": "<machine_code>", "message": "<human readable>", "details": { ... } }
```
Where `error` is a stable snake_case identifier the build agents implement consistently across endpoints. See `API.md` for per-endpoint codes.
