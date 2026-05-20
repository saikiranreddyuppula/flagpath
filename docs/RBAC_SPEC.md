# RBAC + API Key Scopes — Contract

> **All Wave-14 agents work against this contract.** Backend agent implements it, frontend agent renders it, error-message agent uses the documented codes.

## Permission strings

`<resource>:<action>` plus a magic `*` wildcard on either side.

- **Resources:** `flag`, `segment`, `environment`, `project`, `webhook`, `api_key`, `user`, `role`, `audit`, `pending_change`, `scheduled_rollout`.
- **Actions:** `read`, `create`, `update`, `delete`, `approve` (only meaningful on `pending_change`).
- **Wildcards:** `flag:*`, `*:read`, `*:*`.

## Tables (migration `0002_rbac.sql`)

```sql
CREATE TABLE roles (
  id           TEXT PRIMARY KEY,
  key          TEXT UNIQUE NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT,
  is_system    INTEGER NOT NULL DEFAULT 0,
  permissions  TEXT NOT NULL DEFAULT '[]',   -- JSON array of "resource:action"
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE user_roles (
  user_id  TEXT NOT NULL,
  role_id  TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

ALTER TABLE users     ADD COLUMN is_active        INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users     ADD COLUMN deactivated_at   TEXT;
ALTER TABLE api_keys  ADD COLUMN scopes           TEXT NOT NULL DEFAULT '[]';
```

(Postgres / MySQL: matching column types — `BOOLEAN`, `TIMESTAMPTZ`, `JSONB`/`JSON` etc.)

### Seeded system roles

| key      | permissions               | notes |
|----------|---------------------------|-------|
| `admin`  | `["*:*"]`                 | full access; un-editable and un-deletable |
| `editor` | `["flag:*", "segment:*", "environment:*", "audit:read", "webhook:read", "pending_change:*", "scheduled_rollout:*"]` | day-to-day flag management |
| `viewer` | `["*:read"]`              | read-only |

Seeded defaults are created in a startup task. Only `admin` is locked. `editor`, `viewer`, and custom roles can be edited or deleted; deleting a non-admin role removes its user memberships first.

### Backwards compat

On startup, every existing user gets a role membership inferred from the legacy `users.role` column: `admin → admin`, anything else → `editor`. The legacy column stays for a release cycle.

## API surface (under `/api/v1`)

```
GET    /roles                       (perm: role:read)        list
POST   /roles                       (perm: role:create)      { key, name, description?, permissions: [] }
GET    /roles/:id                   (perm: role:read)
PATCH  /roles/:id                   (perm: role:update)      { name?, description?, permissions? }
DELETE /roles/:id                   (perm: role:delete)      409 if role.key == "admin"; otherwise unassigns members then deletes

GET    /users/:id/roles             (perm: user:read)
POST   /users/:id/roles             (perm: user:update)      { roleId }
DELETE /users/:id/roles/:roleId     (perm: user:update)

POST   /users/:id/deactivate        (perm: user:update)      sets is_active=0, deactivated_at=now
POST   /users/:id/activate          (perm: user:update)
DELETE /users/:id                   → 405 Method Not Allowed (replaces hard delete)

# API keys gain scopes
POST   /projects/:projectKey/api-keys
       { name, kind, environment_id?, scopes: ["flag:read", ...] }
PATCH  /api-keys/:id                { name?, scopes? }
GET    /api-keys/:id                response includes scopes

# Auth/me extended
GET /auth/me  → { ..., roles: [{id,key,name}], permissions: [string] }
```

## Authorization model

- **Dashboard requests (JWT):** the JWT middleware loads the user's roles + permissions and stamps them on the request. A `require_permission("flag", "update")` extractor on each mutating handler returns `403 forbidden_permission` if missing.
- **API-key requests:** the apikey middleware reads `api_keys.scopes`. A scope of `["sdk:read"]` covers only `/sdk/v1/*` (the legacy default for SDK-only keys). Non-SDK API surface checks the key's scopes directly.
- **Wildcard match:** `*:*` matches all; `flag:*` matches all flag actions; `*:read` matches all read actions on any resource.

## Error vocabulary

`forbidden_permission` (403) — payload: `{ required: "flag:update", granted: ["flag:read"] }`.
`role_protected` (409) — `admin` role attempted edit/delete.
`role_in_use` (409) — delete a role that still has users assigned.
`user_inactive` (403) — login attempt for a deactivated user.
`scope_required` (403) — API-key request lacked the needed scope; payload includes `required` and `granted`.
