# Flagpath — HTTP API Contract

> Authoritative HTTP contract. Build agents copy request/response shapes verbatim. All routes mounted under **`/api/v1`** unless explicitly absolute. JSON for everything; UTF-8.

---

## 0. Conventions

### 0.1 Auth modes

| Mode | Header | Used by |
|---|---|---|
| **JWT** | `Authorization: Bearer <jwt>` | Dashboard / human users. JWT is HS256, claims `{sub, role, password_version, jti, iat, exp}`. 24h TTL. |
| **API key** | `Authorization: Bearer flg_sk_<base32>` (server) / `flg_ck_<base32>` (client) / `flg_dk_<base32>` (sdk) | SDKs and machines hitting `/sdk/v1/*`. |
| **Public** | none | `POST /auth/login` only. |

### 0.2 Common headers

- `Content-Type: application/json` on all request bodies.
- `Accept-Encoding: gzip` honored on `/sdk/v1/config`.
- `If-None-Match: <etag>` honored on `/sdk/v1/config`.

### 0.3 Pagination

List endpoints that paginate use cursor pagination:
```
?cursor=<opaque>&limit=<int, default 50, max 200>
```
Response includes `{"items":[...], "next_cursor": "<opaque|null>"}`.

### 0.4 Error envelope

Every non-2xx response (except `304`) returns:
```json
{ "error": "<snake_case_code>", "message": "<human>", "details": { ... } }
```

Standard codes used throughout:

| Status | `error` | When |
|---|---|---|
| 400 | `bad_request` | Malformed JSON, missing required field. |
| 401 | `unauthenticated` | Missing/invalid/expired JWT or API key. |
| 401 | `invalid_credentials` | Login with wrong email/password. |
| 403 | `forbidden` | Authenticated but insufficient role. |
| 403 | `password_change_required` | User must change password before any non-auth call. |
| 404 | `not_found` | Resource id does not exist or caller cannot see it. |
| 409 | `conflict` | Generic conflict (uniqueness or cycles). Specific codes below. |
| 409 | `last_admin` / `last_environment` / `self_approval` / `variant_in_use` / `segment_in_use` / `prerequisite_cycle` / `flag_key_taken` / `project_key_taken` / `email_taken` | Domain-specific conflicts. |
| 422 | `validation_failed` / `invalid_rules` / `min_variants` | Body shape OK, semantics rejected. |
| 429 | `rate_limited` | Too many failed logins or SDK calls over budget. |

### 0.5 ID format

All ids are 26-char ULIDs (e.g. `01HX5GZ7C5R3KJK6Q2D8M3WJTA`) unless otherwise stated. Keys (`project.key`, `environment.key`, `flag.key`, `segment.key`) are slug strings matching `^[a-z][a-z0-9-]{1,39}$`.

### 0.6 Timestamps

All timestamps are RFC 3339 UTC (`2026-05-08T12:34:56Z`).

---

## 1. Authentication

### 1.1 `POST /auth/login`
- **Auth:** public.
- **Body:**
  ```json
  { "email": "admin@local", "password": "..." }
  ```
- **200:**
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "expires_at": "2026-05-09T12:34:56Z",
    "user": {
      "id": "01HX5...",
      "email": "admin@local",
      "role": "admin",
      "must_change_password": true,
      "name": null,
      "theme": "system"
    }
  }
  ```
- **Errors:** `401 invalid_credentials`, `429 rate_limited` (5 failures / 5 min / IP+email).

### 1.2 `POST /auth/logout`
- **Auth:** JWT.
- **Body:** none.
- **204** on success.
- **Errors:** `401 unauthenticated`.
- Side effect: token's `jti` is added to `JwtDenylist` until `exp`.

### 1.3 `POST /auth/change-password`
- **Auth:** JWT (allowed even when `password_change_required`).
- **Body:**
  ```json
  { "current": "...", "new": "..." }
  ```
- **204** on success. Bumps `password_version`, invalidating all other JWTs for the user.
- **Errors:** `401 invalid_credentials` (wrong current), `422 validation_failed` (new < 12 chars or missing letter+digit).

### 1.4 `GET /auth/me`
- **Auth:** JWT.
- **200:**
  ```json
  {
    "id": "01HX5...",
    "email": "admin@local",
    "role": "admin",
    "must_change_password": false,
    "name": "Dana",
    "theme": "dark",
    "created_at": "...",
    "last_login_at": "..."
  }
  ```

### 1.5 `PATCH /auth/me`
- **Auth:** JWT.
- **Body:**
  ```json
  { "name": "Dana Patel", "theme": "dark" }
  ```
  Both fields optional. `theme` ∈ `{"light","dark","system"}`.
- **200:** `{ "user": { ... } }` (same shape as §1.4).
- **Errors:** `422 validation_failed`.

---

## 2. Users (admin only)

### 2.1 `GET /users`
- **Auth:** JWT, role `admin`.
- **Query:** `?cursor=&limit=`.
- **200:**
  ```json
  {
    "items": [
      { "id":"...", "email":"alice@acme.com", "role":"member",
        "name":"Alice", "created_at":"...", "last_login_at":"..." }
    ],
    "next_cursor": null
  }
  ```
- **Errors:** `403 forbidden`.

### 2.2 `POST /users`
- **Auth:** JWT, role `admin`.
- **Body:**
  ```json
  { "email": "alice@acme.com", "role": "member", "initial_password": "TempPass1234" }
  ```
- **201:**
  ```json
  { "user": { "id":"...", "email":"alice@acme.com", "role":"member",
              "must_change_password": true, "created_at":"..." } }
  ```
- If no initial password is supplied, the admin response also includes a generated
  `initial_password` once. Share it privately. No email is sent.
- **Errors:** `403 forbidden`, `409 email_taken`, `422 validation_failed`.

### `POST /users/:id/reset-password`

Admins receive `{ "ok": true, "initial_password": "<one-time password>" }`.
The user must change this password at the next login.

### 2.3 `PATCH /users/:id`
- **Auth:** JWT, role `admin`.
- **Body:** `{ "role": "admin" | "member", "name": "..." }` (any subset).
- **200:** `{ "user": { ... } }`.
- **Errors:** `403 forbidden`, `404 not_found`, `409 last_admin`.

### 2.4 `DELETE /users/:id`
- **Auth:** JWT, role `admin`.
- **204** on success.
- **Errors:** `403 forbidden`, `404 not_found`, `409 last_admin`.

---

## 3. Projects

### 3.1 `GET /projects`
- **Auth:** JWT.
- **Query:** `?cursor=&limit=&search=<q>`.
- **200:**
  ```json
  {
    "items": [
      { "id":"...", "key":"checkout", "name":"Checkout",
        "description":"...", "created_at":"...",
        "counts": { "flags": 12, "environments": 3, "segments": 4 } }
    ],
    "next_cursor": null
  }
  ```

### 3.2 `POST /projects`
- **Auth:** JWT (any role).
- **Body:**
  ```json
  { "key": "checkout", "name": "Checkout", "description": "Main checkout funnel" }
  ```
- **201:** project body (same shape as list item, `counts` zero except for default envs).
- **Errors:** `409 project_key_taken`, `422 validation_failed`.
- Side effect: creates default envs `dev` (color `#94a3b8`), `staging` (`#f59e0b`), `prod` (`#ef4444`).

### 3.3 `GET /projects/:id`
- **Auth:** JWT.
- **200:** project body.
- **Errors:** `404 not_found`.

### 3.4 `PATCH /projects/:id`
- **Auth:** JWT, role `admin`.
- **Body:** `{ "name": "...", "description": "..." }` (any subset). `key` is immutable.
- **200:** project body.
- **Errors:** `403 forbidden`, `404 not_found`.

### 3.5 `DELETE /projects/:id`
- **Auth:** JWT, role `admin`.
- **204** on success. Cascades environments, flags, flag-states, segments, api-keys, scheduled-rollouts, pending-changes, webhooks scoped to project.
- **Errors:** `403 forbidden`, `404 not_found`.

---

## 4. Environments

### 4.1 `GET /projects/:id/environments`
- **Auth:** JWT.
- **200:**
  ```json
  {
    "items": [
      { "id":"...", "project_id":"...", "key":"prod", "name":"Production",
        "color":"#ef4444", "require_approval": true, "created_at":"..." }
    ]
  }
  ```

### 4.2 `POST /projects/:id/environments`
- **Auth:** JWT, role `admin`.
- **Body:**
  ```json
  { "key": "qa", "name": "QA", "color": "#3b82f6", "require_approval": false }
  ```
  `color` optional (default `#94a3b8`); `require_approval` optional (default `false`).
- **201:** environment body.
- **Errors:** `403 forbidden`, `409 conflict` (duplicate key per project), `422 validation_failed`.
- Side effect: creates `FlagState` rows with `enabled:false` for every existing flag of the project.

### 4.3 `PATCH /environments/:id`
- **Auth:** JWT, role `admin`.
- **Body:** `{ "name?": "...", "color?": "...", "require_approval?": true }`. `key` is immutable.
- **200:** environment body.
- **Errors:** `403 forbidden`, `404 not_found`.

### 4.4 `DELETE /environments/:id`
- **Auth:** JWT, role `admin`.
- **204** on success. Cascades `FlagState` rows and api-keys scoped to that env.
- **Errors:** `403 forbidden`, `404 not_found`, `409 last_environment`.

---

## 5. Flags

### 5.1 `GET /projects/:id/flags`
- **Auth:** JWT.
- **Query:** `?cursor=&limit=&archived=false&search=<q>&env=<env_key>`.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...",
        "project_id": "...",
        "key": "checkout-v2",
        "name": "Checkout v2",
        "description": "...",
        "kind": "bool",
        "variants": { "on": true, "off": false },
        "default_variant": "off",
        "client_visible": true,
        "prerequisites": [],
        "archived": false,
        "created_at": "...",
        "updated_at": "...",
        "states": {
          "dev":     { "enabled": true,  "default_variant_override": null, "updated_at": "..." },
          "staging": { "enabled": false, "default_variant_override": null, "updated_at": "..." },
          "prod":    { "enabled": false, "default_variant_override": null, "updated_at": "..." }
        }
      }
    ],
    "next_cursor": null
  }
  ```

### 5.2 `POST /projects/:id/flags`
- **Auth:** JWT (any role).
- **Body (boolean):**
  ```json
  {
    "key": "checkout-v2",
    "name": "Checkout v2",
    "description": "Toggles new checkout funnel",
    "kind": "bool",
    "variants": { "on": true, "off": false },
    "default_variant": "off",
    "client_visible": true,
    "prerequisites": []
  }
  ```
- **Body (multivariate string):**
  ```json
  {
    "key": "homepage-banner",
    "name": "Homepage banner",
    "kind": "string",
    "variants": { "control": "Welcome", "treatmentA": "Hello!", "treatmentB": "Howdy" },
    "default_variant": "control"
  }
  ```
- **201:** flag body (with empty `states` keyed by every env in the project).
- **Errors:** `409 flag_key_taken`, `422 validation_failed` / `min_variants`.

### 5.3 `GET /flags/:id`
- **Auth:** JWT.
- **200:** full flag body including all env `states` and per-env `rules`:
  ```json
  {
    "id": "...", "project_id": "...", "key": "checkout-v2",
    "name": "Checkout v2", "description": "...",
    "kind": "bool", "variants": {"on":true,"off":false},
    "default_variant": "off", "client_visible": true,
    "prerequisites": [{ "flag_key": "billing-v2", "variant": "on" }],
    "archived": false, "created_at": "...", "updated_at": "...",
    "states": {
      "prod": {
        "enabled": true,
        "default_variant_override": null,
        "rules": [
          {
            "id": "r1",
            "description": "Enterprise + Acme employees",
            "conditions": [
              { "attribute": "plan", "op": "in", "values": ["enterprise","pro"] },
              { "attribute": "email", "op": "endsWith", "values": ["@acme.com"] }
            ],
            "rollout": { "weights": { "on": 50, "off": 50 }, "bucketBy": "userId" }
          }
        ],
        "updated_at": "..."
      }
    }
  }
  ```

### 5.4 `PATCH /flags/:id`
- **Auth:** JWT (any role).
- **Body:** any subset of:
  ```json
  {
    "name": "...", "description": "...", "archived": true,
    "default_variant": "on", "variants": { "on": true, "off": false, "shadow": false },
    "client_visible": false, "prerequisites": [{"flag_key":"billing-v2","variant":"on"}]
  }
  ```
- **200:** flag body.
- **Errors:** `404 not_found`, `409 variant_in_use`, `409 prerequisite_cycle` (`details.path: [<flag_keys>]`), `422 validation_failed`.

### 5.5 `DELETE /flags/:id`
- **Auth:** JWT (any role) — but **subject to approval workflow**: if any of its envs has `require_approval`, the request enqueues a pending change and returns `202` (see §10).
- **204** on direct success.
- **Errors:** `404 not_found`.

### 5.6 `POST /flags/:id/toggle`
- **Auth:** JWT (any role) — subject to approval workflow.
- **Body:**
  ```json
  { "environment_id": "01HX...", "enabled": true }
  ```
- **200:**
  ```json
  {
    "state": {
      "flag_id": "...", "environment_id": "...",
      "enabled": true, "default_variant_override": null,
      "rules": [...], "updated_at": "..."
    }
  }
  ```
- **202** (approval queued):
  ```json
  { "pending_change_id": "01HX...", "status": "pending" }
  ```
- **Errors:** `403 forbidden`, `404 not_found`, `422 validation_failed`.

### 5.7 `PATCH /flags/:id/targeting`
- **Auth:** JWT (any role) — subject to approval workflow.
- **Body:**
  ```json
  {
    "environment_id": "01HX...",
    "default_variant_override": "off",
    "rules": [
      {
        "id": "r1",
        "description": "Enterprise",
        "conditions": [
          { "attribute": "segment", "op": "in", "values": ["enterprise"] }
        ],
        "rollout": { "variant": "on" }
      },
      {
        "id": "r2",
        "description": "10% rollout for everyone else",
        "conditions": [],
        "rollout": { "weights": { "on": 10, "off": 90 }, "bucketBy": "userId" }
      }
    ]
  }
  ```
- **200:** `{ "state": { ... } }` (same as §5.6).
- **202** (approval queued): same shape as §5.6.
- **Errors:**
  - `404 not_found` (flag or env).
  - `422 invalid_rules` with `details: [{"index":0, "reason":"..."}, ...]` for each invalid rule (unknown variant in rollout, weights ≠ 100, malformed condition, unknown op).
  - `409 conflict` if `default_variant_override` references a missing variant.

#### Allowed condition `op` values
`in`, `notIn`, `equals`, `notEquals`, `contains`, `notContains`, `startsWith`, `endsWith`, `matches`, `gt`, `gte`, `lt`, `lte`, `before`, `after`, `semverGt`, `semverLt`, `semverEq`. The special `attribute:"segment"` resolves against project segments.

---

## 6. Segments

### 6.1 `GET /projects/:id/segments`
- **Auth:** JWT.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "...", "project_id": "...", "key": "enterprise",
        "name": "Enterprise customers",
        "description": "...",
        "conditions": [
          { "attribute": "plan", "op": "in", "values": ["enterprise","pro"] }
        ],
        "created_at": "...", "updated_at": "..."
      }
    ]
  }
  ```

### 6.2 `POST /projects/:id/segments`
- **Auth:** JWT (any role).
- **Body:**
  ```json
  {
    "key": "enterprise",
    "name": "Enterprise customers",
    "description": "...",
    "conditions": [
      { "attribute": "plan", "op": "in", "values": ["enterprise","pro"] }
    ]
  }
  ```
- **201:** segment body.
- **Errors:** `409 conflict` (duplicate key), `422 validation_failed`.

### 6.3 `PATCH /segments/:id`
- **Auth:** JWT (any role).
- **Body:** `{ "name?": "...", "description?": "...", "conditions?": [...] }`. `key` immutable.
- **200:** segment body.
- **Errors:** `404 not_found`, `422 validation_failed`.

### 6.4 `DELETE /segments/:id`
- **Auth:** JWT (any role).
- **204** on success.
- **Errors:** `404 not_found`, `409 segment_in_use` with `details: { "flags": [{"id":"...","key":"checkout-v2","environments":["prod"]}] }`.

---

## 7. API keys

### 7.1 `GET /projects/:id/api-keys`
- **Auth:** JWT.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...", "project_id": "...", "environment_id": "...",
        "kind": "server", "name": "Backend prod",
        "prefix": "flg_sk_ABC123",
        "created_at": "...", "last_used_at": "..."
      }
    ]
  }
  ```
  Plaintext is **never** returned here.

### 7.2 `POST /projects/:id/api-keys`
- **Auth:** JWT (any role).
- **Body:**
  ```json
  { "environment_id": "01HX...", "kind": "server", "name": "Backend prod" }
  ```
  `kind` ∈ `{"server","client","sdk"}`.
- **201:**
  ```json
  {
    "id": "01HX...", "project_id": "...", "environment_id": "...",
    "kind": "server", "name": "Backend prod",
    "prefix": "flg_sk_ABC123",
    "key": "flg_sk_ABC123XYZ789...32bytesBase32",
    "created_at": "..."
  }
  ```
  `key` is the **only** time the plaintext is returned. UI must surface a "copy now" affordance.
- **Errors:** `404 not_found` (env not in project), `422 validation_failed`.

### 7.3 `DELETE /api-keys/:id`
- **Auth:** JWT, role `admin` (or the key's project member, MVP simplification: any member).
- **204** on success.
- **Errors:** `404 not_found`.

### 7.4 `POST /api-keys/:id/rotate`
- **Auth:** JWT, role `admin` (MVP: any member).
- **Body:** none.
- **200:**
  ```json
  {
    "id": "01HX...", "prefix": "flg_sk_DEF456",
    "key": "flg_sk_DEF456...newPlaintext...",
    "rotated_at": "..."
  }
  ```
  The previous hash is invalidated atomically.
- **Errors:** `404 not_found`.

---

## 8. Scheduled rollouts

### 8.1 `GET /scheduled-rollouts`
- **Auth:** JWT.
- **Query:** `?flag_id=&environment_id=&status=pending|fired|cancelled&cursor=&limit=`.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...",
        "flag_id": "...", "environment_id": "...",
        "scheduled_for": "2026-05-12T10:00:00Z",
        "action": "toggle",
        "payload": { "enabled": true },
        "status": "pending",
        "created_by_user_id": "...", "created_at": "...",
        "fired_at": null
      }
    ],
    "next_cursor": null
  }
  ```

### 8.2 `POST /scheduled-rollouts`
- **Auth:** JWT (any role).
- **Body (toggle):**
  ```json
  {
    "flag_id": "01HX...",
    "environment_id": "01HX...",
    "scheduled_for": "2026-05-12T10:00:00Z",
    "action": "toggle",
    "payload": { "enabled": true }
  }
  ```
- **Body (targeting):**
  ```json
  {
    "flag_id": "01HX...",
    "environment_id": "01HX...",
    "scheduled_for": "2026-05-12T10:00:00Z",
    "action": "targeting",
    "payload": {
      "default_variant_override": null,
      "rules": [ /* same shape as §5.7 */ ]
    }
  }
  ```
- **201:** scheduled-rollout body.
- **Errors:** `422 validation_failed` (`scheduled_for < now + 60s`, missing payload fields, invalid rules).

### 8.3 `DELETE /scheduled-rollouts/:id`
- **Auth:** JWT (any role).
- **204** on success. Marks `status:"cancelled"` instead of physical delete (audit-preserving) but the endpoint behaves like a standard DELETE for clients.
- **Errors:** `404 not_found`, `409 conflict` (already fired).

---

## 9. Pending changes (approval workflow)

### 9.1 `GET /pending-changes`
- **Auth:** JWT.
- **Query:** `?environment_id=&status=pending|approved|rejected&cursor=&limit=`.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...",
        "flag_id": "...", "environment_id": "...",
        "requested_by_user_id": "...",
        "action": "flag.toggle",
        "payload": { "enabled": true },
        "status": "pending",
        "reviewer_user_id": null, "reviewed_at": null, "reject_reason": null,
        "created_at": "..."
      }
    ],
    "next_cursor": null
  }
  ```

### 9.2 `POST /pending-changes/:id/approve`
- **Auth:** JWT (any role) — but reviewer must differ from requester.
- **Body:** none.
- **200:**
  ```json
  { "pending_change": { "...": "...", "status": "approved", "reviewer_user_id": "...", "reviewed_at": "..." } }
  ```
  Side effect: applies the change as if the original endpoint had been called by the original requester (so audit log carries the requester as actor and the reviewer as `meta.reviewer`).
- **Errors:** `404 not_found`, `409 self_approval`, `409 conflict` (already approved/rejected).

### 9.3 `POST /pending-changes/:id/reject`
- **Auth:** JWT (any role) — reviewer must differ from requester.
- **Body:**
  ```json
  { "reason": "Wrong env" }
  ```
- **200:** `{ "pending_change": { "...": "...", "status": "rejected", "reject_reason": "...", "reviewer_user_id": "...", "reviewed_at": "..." } }`.
- **Errors:** `404 not_found`, `409 self_approval`, `409 conflict`.

---

## 10. Webhooks (admin)

### 10.1 `GET /webhooks`
- **Auth:** JWT, role `admin`.
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...", "project_id": null, "url": "https://hooks.slack.com/...",
        "events": ["flag.toggle","flag.targeting"],
        "enabled": true,
        "last_error": null, "last_delivered_at": "...",
        "created_at": "..."
      }
    ]
  }
  ```

### 10.2 `POST /webhooks`
- **Auth:** JWT, role `admin`.
- **Body:**
  ```json
  {
    "url": "https://hooks.slack.com/...",
    "events": ["flag.toggle","flag.targeting","flag.created","flag.deleted","scheduled.fired"],
    "secret": "shhh",
    "project_id": "01HX..."
  }
  ```
  `project_id` optional (null = all projects). `secret` optional (no secret = no signature header).
- **201:** webhook body (no `secret` in response).
- **Errors:** `403 forbidden`, `422 validation_failed`.

### 10.3 `PATCH /webhooks/:id`
- **Auth:** JWT, role `admin`.
- **Body:** `{ "url?", "events?", "secret?", "enabled?", "project_id?" }`.
- **200:** webhook body.
- **Errors:** `403 forbidden`, `404 not_found`, `422 validation_failed`.

### 10.4 `DELETE /webhooks/:id`
- **Auth:** JWT, role `admin`.
- **204** on success.
- **Errors:** `403 forbidden`, `404 not_found`.

### 10.5 Delivery format (outbound)

Flagpath POSTs:
```http
POST <url>
Content-Type: application/json
X-Flagpath-Event: flag.toggle
X-Flagpath-Delivery: 01HX...   (delivery ULID, idempotency key)
X-Flagpath-Signature: sha256=<hex hmac of body using secret>   (when secret set)

{
  "event": "flag.toggle",
  "occurred_at": "2026-05-08T12:34:56Z",
  "actor": { "id":"...", "email":"alice@acme.com" },
  "resource": {
    "type": "flag",
    "id": "01HX...",
    "project_id": "...", "project_key": "checkout",
    "environment_id": "...", "environment_key": "prod",
    "flag_key": "checkout-v2"
  },
  "diff": {
    "before": { "enabled": false },
    "after":  { "enabled": true }
  }
}
```
Retries: 1s, 5s, 30s, 2m, 10m. Persistent failure → `enabled:false`, `last_error` set.

---

## 11. Audit log

### 11.1 `GET /audit`
- **Auth:** JWT.
- **Query:**
  ```
  ?project_id=&environment_id=&actor_user_id=&action=&from=<rfc3339>&to=<rfc3339>&cursor=&limit=
  ```
- **200:**
  ```json
  {
    "items": [
      {
        "id": "01HX...",
        "actor_user_id": "...",
        "actor_email": "alice@acme.com",
        "action": "flag.toggle",
        "resource_type": "flag",
        "resource_id": "01HX...",
        "project_id": "...", "environment_id": "...",
        "payload": {
          "before": { "enabled": false },
          "after":  { "enabled": true },
          "meta":   { "reviewer": null }
        },
        "created_at": "..."
      }
    ],
    "next_cursor": null
  }
  ```

Actions emitted:
`auth.login`, `auth.logout`, `auth.password_changed`,
`user.invited`, `user.role_changed`, `user.deleted`,
`project.created`, `project.updated`, `project.deleted`,
`environment.created`, `environment.updated`, `environment.deleted`,
`flag.created`, `flag.updated`, `flag.deleted`, `flag.toggle`, `flag.targeting`,
`segment.created`, `segment.updated`, `segment.deleted`,
`api_key.created`, `api_key.deleted`, `api_key.rotated`,
`scheduled_rollout.created`, `scheduled_rollout.cancelled`, `scheduled_rollout.fired`,
`pending_change.requested`, `pending_change.approved`, `pending_change.rejected`,
`webhook.created`, `webhook.updated`, `webhook.deleted`.

---

## 12. SDK endpoints

These are the routes consumed by language SDKs and by the WASM evaluator running in browsers. Mounted at **`/api/v1/sdk/v1/...`**.

### 12.1 `GET /sdk/v1/config`

Fetch the entire evaluable ruleset for the environment associated with the API key.

- **Auth:** API key. `Authorization: Bearer flg_sk_<...>` (server) / `flg_ck_<...>` (client) / `flg_dk_<...>` (sdk).
- **Headers:**
  - `If-None-Match: "<etag>"` (optional) — if matches current ETag, server returns `304 Not Modified` with no body.
  - `Accept-Encoding: gzip` (optional) — server gzips the body and sets `Content-Encoding: gzip`.
- **200 response headers:**
  - `ETag: "<sha256-of-body>"`
  - `Cache-Control: private, max-age=30`
- **200 body:**
  ```json
  {
    "etag": "abc123def456...",
    "generated_at": "2026-05-08T12:34:56Z",
    "environment": {
      "id": "01HX...", "key": "prod", "name": "Production"
    },
    "project": {
      "id": "01HX...", "key": "checkout", "name": "Checkout"
    },
    "flags": [
      {
        "key": "checkout-v2",
        "kind": "bool",
        "variants": { "on": true, "off": false },
        "default_variant": "off",
        "client_visible": true,
        "prerequisites": [{ "flag_key": "billing-v2", "variant": "on" }],
        "version": 17,
        "state": {
          "enabled": true,
          "default_variant_override": null,
          "rules": [
            {
              "id": "r1",
              "conditions": [
                { "attribute": "segment", "op": "in", "values": ["enterprise"] }
              ],
              "rollout": { "weights": { "on": 50, "off": 50 }, "bucketBy": "userId" }
            }
          ]
        }
      }
    ],
    "segments": [
      {
        "key": "enterprise",
        "conditions": [
          { "attribute": "plan", "op": "in", "values": ["enterprise","pro"] }
        ],
        "version": 4
      }
    ]
  }
  ```
- **For `client`-kind keys:** flags with `client_visible: false` are omitted entirely (and their references in prerequisites are resolved server-side at config-build time so the client sees a derived `prerequisites: []`).
- **304** when `If-None-Match` matches.
- **Errors:** `401 unauthenticated` (missing/invalid/revoked key), `429 rate_limited`.

### 12.2 `POST /sdk/v1/evaluate`

Evaluate one flag for one context, server-side, using the same WASM engine.

- **Auth:** API key (same as §12.1).
- **Body:**
  ```json
  {
    "flag_key": "checkout-v2",
    "context": {
      "userId": "u_42",
      "email": "dana@acme.com",
      "plan": "enterprise",
      "country": "US"
    }
  }
  ```
- **200:**
  ```json
  {
    "flag_key": "checkout-v2",
    "variant": "on",
    "value": true,
    "reason": { "kind": "TARGETING_MATCH", "rule_id": "r1" },
    "flag_version": 17
  }
  ```
  `reason.kind` ∈
  `"TARGETING_MATCH"`, `"FALLTHROUGH"`, `"DEFAULT"`, `"DISABLED"`, `"PREREQUISITE_FAILED"`, `"ERROR"`. When kind is `"PREREQUISITE_FAILED"`, `reason.prerequisite_flag` and `reason.prerequisite_variant` are present. When kind is `"ERROR"`, `reason.error_code` is one of `FLAG_NOT_FOUND`, `TYPE_MISMATCH`, `INVALID_CONTEXT`.
- **Errors:**
  - `401 unauthenticated`
  - `404 not_found` returned **only** if the key cannot see the flag at all (wrong project). For unknown flag within the same project, return `200` with `reason.kind:"ERROR"` and `error_code:"FLAG_NOT_FOUND"` so SDKs do not throw for typos.
  - `422 validation_failed` if `flag_key` or `context` is missing.

### 12.3 Rate limiting

- Per-API-key token bucket: 1000 RPS sustained, burst 2000. Exceeding returns `429 rate_limited` with `Retry-After: <seconds>`.

---

## 13. Quick route index

| Method | Path | Auth | Body | Notes |
|---|---|---|---|---|
| POST | `/auth/login` | public | yes | §1.1 |
| POST | `/auth/logout` | JWT | – | §1.2 |
| POST | `/auth/change-password` | JWT | yes | §1.3 |
| GET | `/auth/me` | JWT | – | §1.4 |
| PATCH | `/auth/me` | JWT | yes | §1.5 |
| GET | `/users` | JWT admin | – | §2.1 |
| POST | `/users` | JWT admin | yes | §2.2 |
| PATCH | `/users/:id` | JWT admin | yes | §2.3 |
| DELETE | `/users/:id` | JWT admin | – | §2.4 |
| GET | `/projects` | JWT | – | §3.1 |
| POST | `/projects` | JWT | yes | §3.2 |
| GET | `/projects/:id` | JWT | – | §3.3 |
| PATCH | `/projects/:id` | JWT admin | yes | §3.4 |
| DELETE | `/projects/:id` | JWT admin | – | §3.5 |
| GET | `/projects/:id/environments` | JWT | – | §4.1 |
| POST | `/projects/:id/environments` | JWT admin | yes | §4.2 |
| PATCH | `/environments/:id` | JWT admin | yes | §4.3 |
| DELETE | `/environments/:id` | JWT admin | – | §4.4 |
| GET | `/projects/:id/flags` | JWT | – | §5.1 |
| POST | `/projects/:id/flags` | JWT | yes | §5.2 |
| GET | `/flags/:id` | JWT | – | §5.3 |
| PATCH | `/flags/:id` | JWT | yes | §5.4 |
| DELETE | `/flags/:id` | JWT | – | §5.5 (approval-aware) |
| POST | `/flags/:id/toggle` | JWT | yes | §5.6 (approval-aware) |
| PATCH | `/flags/:id/targeting` | JWT | yes | §5.7 (approval-aware) |
| GET | `/projects/:id/segments` | JWT | – | §6.1 |
| POST | `/projects/:id/segments` | JWT | yes | §6.2 |
| PATCH | `/segments/:id` | JWT | yes | §6.3 |
| DELETE | `/segments/:id` | JWT | – | §6.4 |
| GET | `/projects/:id/api-keys` | JWT | – | §7.1 |
| POST | `/projects/:id/api-keys` | JWT | yes | §7.2 (returns plaintext once) |
| DELETE | `/api-keys/:id` | JWT | – | §7.3 |
| POST | `/api-keys/:id/rotate` | JWT | – | §7.4 (returns plaintext once) |
| GET | `/scheduled-rollouts` | JWT | – | §8.1 |
| POST | `/scheduled-rollouts` | JWT | yes | §8.2 |
| DELETE | `/scheduled-rollouts/:id` | JWT | – | §8.3 |
| GET | `/pending-changes` | JWT | – | §9.1 |
| POST | `/pending-changes/:id/approve` | JWT | – | §9.2 |
| POST | `/pending-changes/:id/reject` | JWT | yes | §9.3 |
| GET | `/webhooks` | JWT admin | – | §10.1 |
| POST | `/webhooks` | JWT admin | yes | §10.2 |
| PATCH | `/webhooks/:id` | JWT admin | yes | §10.3 |
| DELETE | `/webhooks/:id` | JWT admin | – | §10.4 |
| GET | `/audit` | JWT | – | §11.1 |
| GET | `/sdk/v1/config` | API key | – | §12.1 (ETag, gzip) |
| POST | `/sdk/v1/evaluate` | API key | yes | §12.2 |

**Total routes: 46** (mounted under `/api/v1`).
