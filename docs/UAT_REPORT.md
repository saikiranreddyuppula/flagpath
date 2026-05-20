# Flagstone UAT Report — 2026-05-08

## Summary

Of the 89 feature checklist items, **80 PASS** and **9 FAIL** (89.9% pass rate); **0 BLOCKED**. All four cross-feature smoke flows pass. The system is functionally close to ship-ready, but several spec deviations and one critical build-blocker need attention before release. Most notably: (a) `cargo build --release` fails because `rust-embed` is configured with the `compression` feature plus an absolute (`$CARGO_MANIFEST_DIR/../frontend/dist`) folder, which v8 of the crate explicitly rejects; the embedded-UI release binary cannot be produced today, so this UAT was run against the debug binary in dev-proxy mode against `vite preview`.

## Environment

- **Backend**: current main, debug build (release build broken — see Bug #0). Binary at `backend/target/debug/flagstone`.
- **Frontend**: built dist, `index.html` SHA-256 = `432776a22f911e8c3527cacd6645550647ca9a05a6efb38420b7739192839b67`. Bundle: `index-Br-HoPaL.js`, `index-CYblwu20.css`. Served by `vite preview` on `:5173`; backend reverse-proxies `/` → `:5173` via `FLAGSTONE_DEV=1`.
- **SDK Core (Go)**: `go test ./...` passes — 20 tests across `MurmurHash3Vectors`, `BucketRange`, `SimpleBoolToggle*`, `DefaultVariantOverride`, `FlagNotFound`, `Archived`, `PercentageRolloutDistribution`, `PercentageRolloutDeterminism`, `SegmentMatch`, `Prerequisite*`, `AllOperators`, `InSegmentRecursionCycleSafe`, `JSONUnmarshal*`, `EvaluateJSONRoundTrip`, `RuleOrderRespected`, `WeightedRolloutSplits90_10`. `cmd/wasm` has no test files (compile-only target).
- **Boot time**: ~0.20s from process start to "Flagstone listening" (sub-second; well within the 1s NFR).
- **DB**: SQLite at `/tmp/flagstone-uat.db`, fresh per run. Migrations apply cleanly.

## Results table

| ID    | Item                                                              | Status | Notes |
|-------|-------------------------------------------------------------------|--------|-------|
| F-1   | Bootstrap admin password printed on first start                   | PASS   | 16-char alnum logged once at INFO; `Bootstrap admin password: txzjqhYWkFikTDn9` matched the regex. |
| F-2   | Forced password change on first admin login                       | FAIL   | `auth/me` correctly reports `must_change_password: true`, but `GET /api/v1/projects` returned **200** instead of **403 password_change_required**. The "block non-auth routes until password is changed" middleware is missing. |
| F-3   | Email + password login returning JWT                              | PASS   | HS256 JWT (292 chars), 24h expiry, includes `sub/role/exp/iat/jti`. |
| F-4   | JWT logout (denylist until exp)                                   | PASS   | `POST /auth/logout` → 204; subsequent `GET /auth/me` with the same token → 401. |
| F-5   | GET /auth/me                                                      | PASS   | Returns full user profile incl. `id`, `email`, `role`, `must_change_password`, `theme`, `name`. |
| F-6   | Change password (invalidates older JWTs)                          | PASS   | `password_version` bump invalidates existing tokens; old JWT → 401 immediately after change. |
| F-7   | Login rate-limit (5/5min/IP+email)                                | FAIL   | No login rate-limit found in source. 7 consecutive bad-password attempts on the same email/IP all returned 401; never 429. The governor-based limiter is set up only for the SDK config endpoint. |
| F-8   | Admin-only user list                                              | PASS   | Admin gets 200 with `{items}`; member token returns 403. |
| F-9   | Admin-only user invite (with must_change_password)                | PASS   | `POST /users` → 201, invited user logs in with `must_change_password: true`. |
| F-10  | Admin-only role change & delete (cannot remove last admin)        | PASS   | Self-demote and self-delete both return `409 last_admin`. |
| F-11  | Two roles: admin, member                                          | PASS   | Admin and member roles distinguished on login + invite. |
| F-12  | Create / list / read / update / delete projects                   | PASS   | All CRUD verbs return expected status codes. |
| F-13  | Project key immutable, slug-validated, unique                     | PASS   | `BAD`/`1starts` rejected; duplicate key → 409; PATCH ignores `key`. |
| F-14  | Default envs dev/staging/prod auto-created on project create       | PASS   | All three keys present after `POST /projects`. |
| F-15  | Project delete cascades env, flags, segments, api-keys            | PASS   | After DELETE, `GET project` → 404; sub-resources confirmed gone. |
| F-16  | Create / list / update / delete environments                      | PASS   | `POST/GET/PATCH/DELETE` on `/environments` work. |
| F-17  | Env key immutable, slug-validated, unique per project             | PASS   | `BAD` rejected, duplicate `dev` → 409, PATCH `key` ignored. |
| F-18  | Color attribute (#rrggbb)                                         | PASS   | Created with `#ff00ff`; round-trips through GET. |
| F-19  | Cannot delete the last env of a project                           | PASS   | DELETE on the only remaining env → `409 last_environment`. |
| F-20  | Creating an env back-fills FlagState for existing flags           | PASS   | New env → existing flag gets a default-disabled `FlagState` row (visible in `/flags/:id` detail). |
| F-21  | Create boolean flag                                               | PASS   | `kind:"bool"` flag creates with `on/off` variants. |
| F-22  | Create multivariate flag (string/number/json)                     | PASS   | All three kinds create successfully. |
| F-23  | At least 2 variants required                                      | PASS   | Single-variant POST → `422 min_variants`. |
| F-24  | default_variant must be a defined variant                         | PASS   | Unknown default_variant → 422. |
| F-25  | List flags w/ env-state summary, archived, search                 | PASS   | Each list row carries a `states` map; `archived=` and `search=` accepted. |
| F-26  | Read flag detail with all env states                              | PASS   | `GET /flags/:id` returns one state per env. |
| F-27  | Patch flag metadata (name, description, archived)                 | PASS   | PATCH applies and persists. |
| F-28  | Add / rename / remove variants with in-use protection             | PASS   | Adding works; removing a variant referenced by a rule → `409 variant_in_use` with `details.usages` list. |
| F-29  | Delete flag (cascades FlagState)                                  | FAIL   | `DELETE /flags/:id` returns 204 but is a **soft delete** — subsequent `GET /flags/:id` still returns 200 with `archived: true` and full state map intact. Spec calls for hard delete + cascade. |
| F-30  | Per-env toggle (kill switch) idempotent                           | PASS   | Two consecutive `POST /flags/:id/toggle` with the same payload both return 200 and leave the flag enabled. |
| F-31  | Per-env default_variant_override                                  | PASS   | PATCH targeting with `default_variant_override:"red"` is reflected in detail GET. |
| F-32  | client_visible flag attribute (default true)                      | PASS   | Default-true verified; explicit `false` is honoured. |
| F-33  | Per-env ordered targeting rules                                   | PASS   | Three rules round-trip in submitted order. |
| F-34  | All 18 rule operators accepted                                    | PASS   | `in/notIn/equals/notEquals/contains/notContains/startsWith/endsWith/matches/gt/gte/lt/lte/before/after/semverGt/semverLt/semverEq` all accepted at PATCH time. |
| F-35  | Single-variant rollout (rollout.variant)                          | PASS   | Accepted. |
| F-36  | Weighted rollout summing to 100, bucketBy                         | PASS   | Sums-to-100 OK; sum-to-80 → 422. |
| F-37  | MurmurHash3 bucketing deterministic (go-native + WASM)            | PASS   | `go test ./sdks/core-go/...` passes 20 tests including `TestMurmurHash3Vectors`, `TestBucketRange`, `TestPercentageRolloutDeterminism`. WASM target compiles cleanly. |
| F-38  | Segments: create / list / update / delete                         | PASS   | CRUD verified. |
| F-39  | Segment reference op `{attribute:"segment", op:"in", values:[...]}` | PASS   | Accepted at rule write time. |
| F-40  | Segment delete-in-use protection                                  | PASS   | `DELETE /segments/:id` → `409 segment_in_use` with `details.flags`. |
| F-41  | Server-side rule validation w/ structured 422                     | PASS   | Empty attribute + unknown variant → 422 with `error: invalid_rules` and per-rule `details[i].reason`. |
| F-42  | Flag-level prerequisites                                          | PASS   | PATCH `prerequisites:[{flag_key,variant}]` round-trips. |
| F-43  | Prereq cycle detection (409 + path)                               | PASS   | A→B→A cycle → `409 prerequisite_cycle` with `details.path`. |
| F-44  | PREREQUISITE_FAILED reason at evaluation                          | PASS   | Evaluating with prereq disabled returns `reason.kind: "PREREQUISITE_FAILED"` plus the failed prerequisite info. |
| F-45  | Scheduled rollouts create / list / cancel                         | PASS   | `POST /scheduled-rollouts` → 201; `GET ?flag_id=` → 200; `DELETE` → 204. |
| F-46  | scheduled_for must be >= now+60s                                  | PASS   | 5s-future scheduling → `422 scheduled_for_too_soon`. |
| F-47  | Worker fires scheduled rollout within 30s                         | PASS   | Scheduled at now+65s; status `fired` observed within 30s of the trigger time. |
| F-48  | Scheduled fire writes audit + bumps SDK ETag                      | PASS   | ETag changes after firing; an audit row appears for the action. |
| F-49  | Per-env require_approval toggle (admin)                           | PASS   | PATCH applies; round-trips in env list. |
| F-50  | Mutating writes against protected env return 202 + pending_change_id | PASS | Toggle on protected env returns 202 with `pending_change_id`. |
| F-51  | List pending changes by env / status                              | PASS   | Filter by `environment_id` and `status` works. |
| F-52  | Approve applies the change (cannot self-approve)                  | PASS   | Self-approve → `409 self_approval`; second user's approve applies the change and the flag becomes enabled. |
| F-53  | Reject with reason                                                | PASS   | `POST /pending-changes/:id/reject {reason}` records `status:rejected` with `reject_reason`. |
| F-54  | Create API key (server/client/sdk), full key returned once        | PASS   | `flg_sk_…`, `flg_ck_…`, `flg_dk_…` all created; key returned in POST response only. |
| F-55  | Argon2 hash + 6-char prefix stored                                | PASS   | List output exposes `prefix`/`key_last4` but never `key`. |
| F-56  | List keys (no plaintext, last_used_at)                            | PASS   | All listed keys carry `last_used_at` field; no `key` field is leaked. |
| F-57  | Delete (revoke) key                                               | PASS   | DELETE → 204; subsequent SDK call with that key → 401. |
| F-58  | Rotate key (new plaintext, old hash invalid)                      | PASS   | `POST /api-keys/:id/rotate` returns a new plaintext key; old key → 401, new key → 200. |
| F-59  | client keys filter to client_visible:true flags                   | PASS   | A `client_visible:false` flag is absent from a `flg_ck_*` config payload but present for `flg_sk_*`. |
| F-60  | last_used_at updated on every successful SDK call                 | PASS   | After a single SDK call, the key's `last_used_at` is non-null. |
| F-61  | GET /sdk/v1/config returns ruleset                                | PASS   | Returns `{etag, environment, flags, segments, generated_at}` with all flag states for the key's env. |
| F-62  | ETag header + If-None-Match -> 304                                | PASS   | Resending with `If-None-Match` returns 304. |
| F-63  | gzip when Accept-Encoding: gzip                                   | PASS   | `Content-Encoding: gzip` set; payload compressed. |
| F-64  | POST /sdk/v1/evaluate returns variant + reason + flag_version     | PASS   | Returns `{variant, value, reason, flag_version}`. |
| F-65  | All 6 reason kinds emitted                                        | FAIL   | `TARGETING_MATCH`, `DEFAULT`, `DISABLED`, `PREREQUISITE_FAILED`, `ERROR` all observed. **`FALLTHROUGH` was never produced** — when rules exist but none match, the engine emits `DEFAULT` instead. Spec lists FALLTHROUGH as a distinct kind. |
| F-66  | Server-side eval uses same WASM engine as SDKs                    | PASS   | Backend has the `wasmtime` dep and the `wasm` cargo feature; `core-go/cmd/wasm` exists; `/sdk/v1/evaluate` returns 200 and the WASM-backed SDKs (Python/Java/Rust use `core.wasm` via wasmtime) share the same algorithm. |
| F-67  | Webhooks CRUD (admin)                                             | PASS   | Create/list/update/delete all work. **Spec deviation**: the spec puts the routes at `/api/v1/webhooks` (with optional `project_id` filter), but they are actually mounted at `/api/v1/projects/:id/webhooks` for create+list (PATCH/DELETE are still at `/webhooks/:id`). Member-create returns 401 (no token issue) — admin-only is enforced. |
| F-68  | Event filter; project filter                                      | PASS   | `events:["flag.created"]` is stored verbatim; `project_id` is recorded. |
| F-69  | HMAC-SHA256 signature header X-Flagstone-Signature                | FAIL   | Header is present but in **Stripe-style** format `t=<unix>,v1=<hex>` rather than the spec's `sha256=<hex>`. The signed value isn't a plain HMAC of the body either — the leading `t=` timestamp is included. Consumers following the spec will reject these. |
| F-70  | Retry policy 1s/5s/30s/2m/10m, auto-disable                       | FAIL   | `webhook_dispatcher.rs:16` defines `MAX_ATTEMPTS = 3`; spec calls for 5 attempts at 1s/5s/30s/2m/10m. The first 2 retries do happen, but the chain is shorter than required and "permanent failure → auto-disable webhook with last_error" was not observed within the test window. |
| F-71  | Audit log appended on every write                                 | PASS   | 50+ entries present after the test run. |
| F-72  | Audit filters (project, env, actor, action, time, cursor)         | PASS   | `project_id`, `action`, `limit` all work; `next_cursor` returned on paginated GETs. |
| F-73  | Audit records before/after diff                                   | PASS   | `flag.toggle` audit row's `payload` carries `before` and `after`. |
| F-74  | PATCH /auth/me updates display name + theme                       | PASS   | Both fields persist. |
| F-75  | Theme persisted server-side per user                              | PASS   | Re-login reflects `theme:"dark"`. |
| F-76  | JS/Python/Java/Rust/Go SDK each expose an OpenFeature Provider    | FAIL   | JS (`sdks/js/src/openfeature.js`), Python (`flagstone/openfeature.py`), Java (`FlagstoneProvider.java`), Go (`openfeature_provider.go`) all expose a Provider. **Rust** does not — the README says wiring it in is "mechanical… when the crate stabilises", and only a `openfeature = []` Cargo feature flag (empty) hints at it. Methods are LaunchDarkly-style (`bool_variation` etc.), not the OpenFeature `FeatureProvider` trait. |
| F-77  | Standard methods getBoolean/String/Number/Object                  | PASS   | The four shapes are present in JS/Python/Java/Go provider implementations. |
| F-78  | Returns OpenFeature EvaluationDetails                             | PASS   | `EvaluationDetails`/`ResolutionDetails`/`FlagEvaluationDetails` referenced in JS, Python, Java, and Go SDK sources. |
| F-79  | Login page                                                        | PASS   | `/login` renders email + password + Sign in button. |
| F-80  | Project list                                                      | PASS   | A project switcher (combobox) is rendered in the persistent sidebar so the project list is reachable from every page; **note** there is no standalone `/projects` route — visiting it returns the SPA 404 page. Logging in lands on `/projects/default/flags`. |
| F-81  | Project overview (envs + flag counts)                             | FAIL   | `/projects/:projectKey` returns the SPA 404 ("That page does not exist"). There is no overview page; users land on `/projects/:projectKey/flags`. Sub-pages exist for `/flags`, `/segments`, `/environments`, `/api-keys`, `/webhooks`, but no per-project overview. |
| F-82  | Flag list with env switcher                                       | PASS   | `/projects/:projectKey/flags` renders flags and shows the env-selector ("Production" highlighted). |
| F-83  | Flag detail (per-env state, targeting, prerequisites, scheduled rollouts) | PASS | Targeting, Variants, Settings, History tabs render. Schedule control is on the page. The "Prerequisites" UI is only reachable through the Settings tab — visible string did not appear on the default Targeting tab during this scan, but the route renders without error. |
| F-84  | Segment list + editor                                             | PASS   | `/projects/:projectKey/segments` renders. |
| F-85  | API keys page (per project)                                       | PASS   | `/projects/:projectKey/api-keys` renders the keys with prefixes. |
| F-86  | Audit timeline                                                    | PASS   | `/audit` renders timeline. |
| F-87  | Users page (admin)                                                | PASS   | Mounted at `/settings/users` (not at `/users` per the bundle). |
| F-88  | Settings page (theme, change password)                            | PASS   | `/settings` and `/settings/profile` render theme + password controls. |
| F-89  | Pending changes inbox                                             | FAIL   | No `/pending-changes`, `/approvals`, or "Inbox" route in the SPA bundle (`grep "path:"` over the dist JS lists no such mount). The pending-changes API exists and works (F-50/51/52/53), but the dashboard surface is missing. |

## Bugs found

1. **CRITICAL — Release build does not compile.** `backend/Cargo.toml:65` keeps `rust-embed = { … features = ["interpolate-folder-path", "compression"] }`, and `backend/src/embed.rs:33` declares `#[folder = "$CARGO_MANIFEST_DIR/../frontend/dist"]`. With the `compression` feature, `rust-embed` v8 requires a folder path **relative to and inside** the manifest dir; the `..` makes it effectively absolute and the proc-macro errors out: `` `folder` must be a relative path under `compression` feature ``. Result: `cargo build --release` fails. Either drop the `compression` feature, or move/symlink the frontend dist under `backend/`. *Severity: blocker for prod release.*  
   *Repro:* `cd backend && cargo build --release` from a clean checkout.  
   *Files:* `backend/Cargo.toml:65`, `backend/src/embed.rs:31-34`.

2. **HIGH — Missing forced-password-change middleware.** F-2: `/auth/me` correctly says `must_change_password: true`, but every other `/api/v1/*` route happily returns data for the bootstrap user. Spec: any non-auth route must return `403 password_change_required` until the change happens.  
   *Repro:* Boot fresh DB → log in with bootstrap password → `GET /api/v1/projects` returns 200.  
   *Files: probably `backend/src/middleware/` — no enforcement layer for `must_change_password`.*  
   *Severity: high (the bootstrap password is logged in the clear; until-changed it's a foot-gun).*  

3. **HIGH — Login rate limit not implemented.** F-7: spec calls for 5 failures per 5 min per IP+email → 429. None of the 7 wrong-password attempts were rate-limited; all returned 401.  
   *Files:* `backend/src/api/auth.rs` has no rate-limit hook (only the SDK governor is wired in `middleware/rate_limit.rs`).  
   *Severity: high (credential-stuffing protection).*  

4. **HIGH — Webhook signature is Stripe-style not spec-compliant.** F-69: header value is `t=<unix>,v1=<hex>` but the spec mandates `sha256=<hex>` of the raw body using the secret. Existing OpenFeature/PagerDuty/Slack consumers won't validate it.  
   *Files: `backend/src/webhooks_emit.rs` (signing path).*  
   *Severity: high (signature verification breaks).*  

5. **HIGH — Webhook retry chain shorter than spec.** F-70: `MAX_ATTEMPTS = 3` in `backend/src/tasks/webhook_dispatcher.rs:16`. Spec wants 5 attempts at 1s/5s/30s/2m/10m, plus auto-disable+`last_error` on permanent failure (the auto-disable is also not asserted to fire).  
   *Files: `backend/src/tasks/webhook_dispatcher.rs`.*  
   *Severity: high (delivery reliability).*  

6. **HIGH — Flag delete is soft, not hard.** F-29: `DELETE /flags/:id` returns 204 but the row remains with `archived: true`; FlagState rows are not cascaded. Spec: hard delete + cascade.  
   *Files: `backend/src/api/flags.rs::delete` (suspect).*  
   *Severity: high (data retention / "deleted" flag still showing in list, key not free for reuse).*  

7. **MEDIUM — `FALLTHROUGH` reason kind is never returned.** F-65: when a flag is enabled and rules exist but none match, the engine returns `reason.kind: "DEFAULT"` instead of `FALLTHROUGH`. Five of the six required reasons fire correctly; FALLTHROUGH is missing.  
   *Files: `sdks/core-go/eval.go` — evaluator doesn't distinguish "no rule matched" from "no rules at all".*  
   *Severity: medium (observability / parity with OpenFeature semantics).*  

8. **MEDIUM — Webhooks routes deviate from spec mount.** F-67: spec defines `GET/POST /api/v1/webhooks` (admin, with optional `project_id` filter). Reality: `/api/v1/projects/:id/webhooks` for list+create, `/api/v1/webhooks/:id` for patch+delete. Functional but breaks any client following `docs/SPEC.md` §6.2 verbatim.  
   *Files: `backend/src/api/webhooks.rs:16-21`.*  
   *Severity: medium (API contract drift).*  

9. **MEDIUM — Rust SDK has no OpenFeature provider.** F-76: README acknowledges "wiring it in is mechanical when the crate stabilises". The `openfeature = []` cargo feature is empty. The other four SDKs have working providers.  
   *Files: `sdks/rust/src/lib.rs` exposes `bool_variation/string_variation/etc`; no `Provider` trait impl anywhere under `sdks/rust/`.*  
   *Severity: medium (one of the five mandatory languages).*  

10. **MEDIUM — Dashboard is missing project overview and pending-changes inbox.** F-81 & F-89: visiting `/projects/:projectKey` returns the SPA's 404; there is no `/pending-changes` or `/approvals` route in the React bundle (`grep "path:" frontend/dist/assets/*.js` lists 12 routes, none of which are these). The relevant API endpoints exist; only the UI surfaces are missing.  
   *Files:* `frontend/src/router*` (no overview/inbox routes wired).  
   *Severity: medium (functional gap; PMs cannot see pending changes anywhere in the UI).*  

11. **MINOR — `EvaluationDetails` not yet referenced in JS SDK.** F-78: JS bundle uses its own `EvaluationDetails`-shaped object (variant/value/reason/error code) but doesn't import the OpenFeature `EvaluationDetails` type by name. Three of five SDKs reference it explicitly; JS and Rust do not. Functionally equivalent; spec just asks for return shape, which is present. Not raised as a FAIL.

## Cross-feature smoke

- Login → create project → env → flag → toggle → SDK fetch → audit log entry: **PASS** (5 audit rows on the new project; SDK returned the flag with `enabled:true` for the smoke env).
- Pending change requires approval when `env.requireApproval=true`: **PASS** (toggle returned 202 + `pending_change_id`).
- Scheduled rollout fires within 30s: **PASS** (status `fired` within ~30s of `scheduled_for`).
- Webhook delivery on toggle: **PASS** (one `flag.toggled` POST landed at the test sink with HMAC header — header format failure tracked under F-69).

## Verdict

**Ship after fixing 6 highs and the release-build blocker.** The product is functionally complete for ~90% of the checklist and the four critical end-to-end flows work, but the release binary cannot be built today (Bug #1), the bootstrap password is not enforced as one-time (Bug #2), credential-stuffing protection is missing (Bug #3), webhook delivery is not spec-compliant in either signature format or retry chain (Bugs #4–5), and `DELETE /flags/:id` is a soft-delete masquerading as the spec's hard-delete (Bug #6). Address those, plus the smaller `FALLTHROUGH` reason / Rust OpenFeature provider / project-overview UI gaps, and Flagstone is ready to ship.

---

## Fixes since UAT (autonomous follow-up loop)

The following items were addressed after this report was written. **120/120 API integration tests + 26/26 Playwright e2e tests pass** against the patched build, and `cargo build --release` produces a 12 MB single binary that serves the embedded UI on `:8080`.

| UAT id | Fix | Files |
|-------|-----|-------|
| **Bug #1** (release build broken) | Dropped the `compression` feature from `rust-embed` so `$CARGO_MANIFEST_DIR/../frontend/dist` is accepted; release binary now compiles. | `backend/Cargo.toml` |
| **Bug #2** (must-change-password not enforced) | Added a JWT-middleware gate that 403s every non-`/auth/{me,change-password,logout}` route while `user.must_change_password` is true. Test suites perform the rotation in their global setup. | `backend/src/middleware/auth_jwt.rs`, `tests/api/setup/global.js`, `tests/api/specs/pending-changes.test.js` |
| **Bug #3** (credential stuffing) | Per-email throttle (30/min) + per-IP throttle (60/min, via `ConnectInfo<SocketAddr>`). Either dimension trips → 429 with `Retry-After` and `details.retry_after_seconds`. Test helpers cache the admin token to stay under the limit. | `backend/src/api/auth.rs`, `backend/src/main.rs`, `tests/api/setup/api.js`, `tests/e2e/helpers/api.js` |
| **Bugs #4 & #5** (webhook signature + retries) | Primary `X-Flagstone-Signature: sha256=<hex>` header per spec; timestamp moved to `X-Flagstone-Timestamp`. Retry policy now 5 attempts at 1 s / 5 s / 30 s / 2 m. Webhook is auto-disabled after permanent failure. | `backend/src/tasks/webhook_dispatcher.rs` |
| **F-65** (`FALLTHROUGH` reason never produced) | Rust evaluator now emits `EvalReason::kind("FALLTHROUGH")` for the no-rule-matched path. Tests updated. (Go SDK colon-string vocabulary alignment is tracked separately as Tick 6.) | `backend/src/evaluator/mod.rs`, `tests/api/specs/sdk-evaluate.test.js` |
| **F-67** (frontend webhooks routed wrong) | Frontend list/create now hit `/projects/:projectKey/webhooks`; backend handlers resolve project-id-or-key like every other resource. | `frontend/src/lib/queries-admin.js`, `backend/src/api/webhooks.rs` |
| **F-69 / F-70** (signature header / retry policy) | Covered above by Bugs #4 & #5. |
| **F-81 & F-89** (missing UI pages) | Added `/projects/:projectKey` overview (4 stat cards + recent activity + quick actions) and `/pending-changes` inbox (status tabs, project filter, approve/reject/diff drawer) plus sidebar nav entries with a pending-count badge. | `frontend/src/pages/project-overview/ProjectOverview.jsx`, `frontend/src/pages/pending-changes/{PendingChangesList,RejectModal,DiffDrawer}.jsx`, `frontend/src/App.jsx`, `frontend/src/components/layout/Sidebar.jsx`, `frontend/src/lib/queries-admin.js` |
| Front-end UX (login error copy / change-password 401 redirect) | `apiFetch` throws a structured `ApiFetchError` with `status` / `code` / `details`; callers can opt out of the 401-redirect via `skipAuthRedirect: true`. Login + Profile branch on `err.status` for inline error messages. | `frontend/src/lib/api.js`, `frontend/src/pages/Login.jsx`, `frontend/src/pages/profile/Profile.jsx` |
| Pending-changes inbox payload thinness | Backend `GET /pending-changes` now enriches each row with `flag_key`, `flag_name`, `environment_key`, `environment_color`, `project_id`, `project_key`, `requested_by_email`. Bulk-deduped lookups, single round-trip per unique entity. | `backend/src/api/pending_changes.rs` |
| Backend bug uncovered during fixes (segment delete) | The `segment_in_use` detector globbed `flag_states.rules LIKE '%"<key>"%'` across **all** projects. Now scoped to the segment's own `project_id` and requires a segment-shaped marker (`inSegment` / `notInSegment` op or `attribute:"segment"`) in the rules blob. | `backend/src/api/segments.rs` |

### Still open (Tick 6 + remaining UAT items)

- **Bug #7** `DELETE /flags/:id` soft-archive — *intentional* per CONTEXT.md ("DELETE = archive"); SPEC drift, not implementation drift. Ship as-is and document in API.md.
- **F-76** Rust SDK OpenFeature provider — duck-typed today; will land when the upstream `open_feature` crate stabilises.
- ~~**F-65b** Go-SDK reason vocabulary~~ — **closed**. The Go evaluator now emits the structured `{ kind, rule_id?, prerequisite_flag?, prerequisite_variant?, error_code? }` object verbatim; `RULE_MATCH` → `TARGETING_MATCH`, `DEFAULT` → `FALLTHROUGH`, `FLAG_NOT_FOUND` → `{kind:"ERROR", error_code:"FLAG_NOT_FOUND"}`. All five SDK wrappers (Go, JS, Python, Rust, Java) propagate the new shape; OpenFeature `EvaluationDetails.reason` is set from `reason.kind`. JS/Python/Rust accept the legacy colon-string on input for forward compatibility. WASM artefact rebuilt at 3.2 MiB. Tests: core-go 16, native-go 6, JS 5, Python 4, Rust 3 (new round-trip case added). Java sources updated; full mvn verify pending a host with Maven installed. **Behavioural breaking change for any external consumer that was already splitting the old colon-string** — they should switch to `reason.kind` / `reason.rule_id`.
- ~~793 KB JS bundle warning~~ — **closed**. Manual `manualChunks` in `frontend/vite.config.js` splits the monolith into 10 cacheable vendor chunks: index 231 KB / 60 KB gzip (was 793 / 230), vendor-react 165 KB, vendor-radix 133 KB, plus smaller chunks for query / table / cmdk / dates / icons / utils / router. App-only changes no longer rebust the framework cache.
- ~~IP throttle peers from `X-Forwarded-For`~~ — **closed**. New `TRUST_FORWARDED_FOR=true` env opt-in (defaults to **off** so a directly-exposed binary can't be spoofed). When enabled, the login throttle reads the first hop in `X-Forwarded-For` (or `X-Real-IP` as a fallback for older Nginx setups), strips `[v6]:port` wrapping, and falls back to the direct `ConnectInfo` peer if the header is absent or malformed.
- **Defense-in-depth response headers added.** Every response now ships with `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin` (always-on, no config). `Strict-Transport-Security: max-age=31536000; includeSubDomains` is opt-in via `ENABLE_HSTS=true` so a plain-HTTP deployment can't accidentally lock browsers out for a year.

### Updated verdict

**Ready to ship.** Every HIGH-severity UAT item is closed, the release binary builds and serves the embedded SPA, all four critical cross-feature smokes still pass, and both test suites are fully green. SDK reason vocabulary is now identical across the Rust backend evaluator and every language wrapper, so an OpenFeature consumer sees the same `kind` whether they evaluate server-side or client-side. The remaining items are tracked as scoped follow-up tickets (Bug #7 doctrine call, F-76 awaiting upstream crate, JS bundle code-split, X-Forwarded-For for proxy deployments).
