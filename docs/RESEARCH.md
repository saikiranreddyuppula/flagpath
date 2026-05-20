# Flagstone — Competitive Research & Feature Superset

> Audience: PM agent + downstream build agents. Goal: make sure Flagstone matches every flag-management feature shipped by major vendors, then cut intelligently for MVP-1. Read [`CONTEXT.md`](../CONTEXT.md) before this; the architecture there is fixed and bounds what is achievable.

The seven products surveyed: **LaunchDarkly** (LD), **Unleash** (UL), **Flagsmith** (FS), **ConfigCat** (CC), **PostHog Feature Flags** (PH), **Statsig** (ST), **GrowthBook** (GB). Where one product calls a feature by a different name, the canonical name in the table is the most descriptive (e.g. "rule-set" rather than "activation strategy"); column note explains the mapping.

---

## 1. Competitive matrix

Legend: `✓` shipped • `~` partial / behind a paid tier or limited • `✗` not shipped • `n/a` doesn't apply to that product's model.

### 1a. Flag types & evaluation

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Boolean flag                                         | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Multivariate (string)                                | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Numeric flag                                         | ✓   | ✓   | ~   | ✓   | ~   | ✓   | ✓   |
| JSON flag / structured value                         | ✓   | ✓ (variant payload) | ✓ (remote config) | ✓ | ✓ (payloads)  | ✓ (dynamic config) | ✓ |
| Variant payloads alongside on/off                    | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Default + fallback variant                           | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Server-side eval (REST endpoint)                     | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Client-side / SDK-local eval (no per-eval network)   | ✓   | ✓   | ✓   | ✓   | ✓ (local eval) | ✓ | ✓ |
| Streaming updates (SSE / WebSocket)                  | ✓   | ✗ (poll) | ~ (real-time add-on) | ✗ (poll) | ✗ (poll) | ✓ | ✓ |
| Polling fallback                                     | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| ETag / 304 on config endpoint                        | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Edge / Relay proxy                                   | ✓   | ✓ (Edge proxy) | ✓ (Edge) | ✓ (Proxy) | ✗ | ✗ | ~ |
| Bootstrap payload (no first-fetch race)              | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| OpenFeature provider                                 | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |

### 1b. Targeting

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Per-environment targeting state                      | ✓   | ✓   | ✓   | ✓   | ~ (project-level) | ✓ | ✓ |
| Ordered rule list (first match wins)                 | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| AND within a rule, OR across rules                   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Individual user / identity targeting                 | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Identity overrides per environment                   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ~   |
| Custom attributes (string/number/bool/array/date)    | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Operators: in, equals, contains, startsWith, endsWith| ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Operators: regex, semver, date before/after          | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ~ (semver/date) |
| Numeric operators (>, ≥, <, ≤)                       | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Case-insensitive string match toggle                 | ✓   | ✓   | ~   | ✓   | ~   | ~   | ~   |
| Reusable segments (saved rule groups)                | ✓   | ✓   | ✓   | ✓ (only on Pro) | ✓ (cohorts) | ✓ | ✓ (saved groups) |
| Negative rules (not in segment)                      | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Big-segment / list-based segment (uploadable IDs)    | ✓   | ✗   | ✗   | ✗   | ~   | ✓   | ~   |
| Multi-context / context kinds (user, org, device…)   | ✓   | ~ (groups via custom ctx) | ✓ (identities + traits) | ✓ (user) | ✓ (groups) | ✓ (units) | ✓ |
| Mutually exclusive experiments / namespaces          | ~   | ~   | ✗   | ✗   | ✗   | ✓ (layers) | ✓ (namespaces) |

### 1c. Rollout & lifecycle

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Percentage rollout, deterministic bucketing          | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Bucket-by attribute (custom stickiness key)          | ✓   | ✓   | ✓   | ✓   | ✓ (group) | ✓ | ✓ |
| Multivariate weighted rollout (sum=100%)             | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Scheduled changes (turn flag/rule on at time T)      | ✓   | ✗   | ~ (paid)   | ~ (paid) | ~ | ✓ | ~ |
| Multi-step scheduled rollout (5%→25%→100%)           | ✓   | ✗   | ✗   | ~   | ✗   | ✓   | ~   |
| Prerequisite flags                                   | ✓   | ~ (parent dep) | ✗ | ✗ | ✗ | ~ (gate-on-gate) | ✓ |
| Kill switch (instant disable, no rules eval)         | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Flag triggers (webhook URL flips a flag)             | ✓   | ✗   | ✗   | ✗   | ✗   | ✗   | ✗   |
| Stale flag detection                                 | ✓   | ~   | ~   | ✓   | ✓   | ✓   | ~   |
| Code references (find flag usage in repo)            | ✓   | ~ (Enterprise) | ✓ (SCIM-light) | ✓ | ✗ | ✓ | ~ |
| Flag archive (keep history but disable)              | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Temporary vs permanent flag tag                      | ✓   | ✓   | ~   | ~   | ~   | ✓   | ~   |

### 1d. Governance

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Per-environment approval / change requests           | ✓   | ✓   | ~ (paid) | ~ (paid) | ✗ | ✓ | ✓ |
| Toggle-protect / require comment on change           | ✓   | ✓   | ~   | ~   | ✗   | ✓   | ~   |
| Audit log (immutable, paginated)                     | ✓   | ✓   | ✓   | ✓   | ~   | ✓   | ✓   |
| Per-flag activity timeline                           | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Reasons / change descriptions                        | ✓   | ✓   | ~   | ~   | ✗   | ✓   | ✓   |
| Role-based access (admin/maintainer/member/viewer)   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Custom roles / fine-grained permissions              | ✓   | ✓ (paid) | ~ | ~ | ✗ | ✓ | ~ |
| SSO (SAML / OIDC)                                    | ✓   | ✓ (paid) | ✓ (paid) | ✓ (paid) | ✓ | ✓ | ✓ |
| SCIM provisioning                                    | ✓   | ✓ (paid) | ~ | ~ | ✓ | ✓ | ~ |
| 2FA / MFA on dashboard login                         | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Per-project / per-env API keys with revocation       | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Mobile SDK key vs server SDK key separation          | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ~   |

### 1e. Integrations & extensibility

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Outbound webhooks on flag change                     | ✓   | ✓   | ✓   | ✓   | ~   | ✓   | ✓   |
| Slack / Teams notifications                          | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ~   |
| GitHub / GitLab integration (links + PRs)            | ✓   | ✓   | ~   | ✓   | ✗   | ✓   | ✓   |
| Datadog / NR / Honeycomb event annotations           | ✓   | ✓   | ~   | ✓   | ✗   | ~   | ~   |
| Terraform provider                                   | ✓   | ✓   | ✓   | ✓   | ✗   | ✓   | ✓   |
| REST API (full management surface)                   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| GraphQL API                                          | ✗   | ✗   | ✗   | ✗   | ✓   | ✗   | ✓   |
| Import/export (JSON dump of rules)                   | ✓   | ✓   | ✓   | ~   | ~   | ✓   | ✓   |

### 1f. SDK ecosystem (counts approximate, May 2026)

| Coverage                                             | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Server-side SDKs (Go, Java, Python, .NET, Node, Ruby, PHP, Rust) | ✓ | ✓ | ✓ | ✓ | ~ | ✓ | ✓ |
| Browser JS SDK                                       | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| iOS / Swift                                          | ✓   | ~   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Android / Kotlin                                     | ✓   | ~   | ✓   | ✓   | ✓   | ✓   | ✓   |
| React / React Native helpers                         | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Edge worker SDK (CF Workers, Vercel Edge)            | ✓   | ~   | ✓   | ✓   | ~   | ~   | ✓   |
| OpenFeature provider parity                          | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |

### 1g. Observability & experimentation

| Feature                                              | LD  | UL  | FS  | CC  | PH  | ST  | GB  |
|------------------------------------------------------|-----|-----|-----|-----|-----|-----|-----|
| Per-flag evaluation count / hit graph                | ✓   | ~   | ~   | ✓   | ✓   | ✓   | ✓   |
| "Last evaluated" timestamp per flag/env              | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| Variant distribution chart                           | ✓   | ~   | ✗   | ✓   | ✓   | ✓   | ✓   |
| Built-in A/B test stats engine                       | ~   | ✗   | ✗   | ✗   | ✓   | ✓   | ✓   |
| Holdouts (excluded from all experiments)             | ~   | ✗   | ✗   | ✗   | ✗   | ✓   | ✓   |
| Session replay tied to flag                          | ✗   | ✗   | ✗   | ✗   | ✓   | ✓   | ✗   |
| Early-access program / public preview UI            | ~   | ✗   | ✗   | ✗   | ✓   | ✗   | ✗   |

---

## 2. Feature superset

Each feature: **name** — one-line description — **[tag]** where tag is `MVP-1` (must ship in this build), `MVP-2` (next iteration), or `nice-to-have` (deferred / commercial-tier).

### 2.1 Flag types

- **Boolean flag** — single on/off variant. **[MVP-1]**
- **Multivariate string flag** — N named variants, default variant. **[MVP-1]**
- **Number flag** — variant value is a number; same eval semantics. **[MVP-1]**
- **JSON flag** — variant value is an arbitrary JSON object (server config use-case). **[MVP-1]**
- **Variant payload** — every variant carries a typed value the SDK returns; replaces "remote config" as a separate concept. **[MVP-1]**
- **Permanent vs temporary flag** — UI label + filter; affects stale-detection grace period. **[MVP-2]**

### 2.2 Targeting

- **Per-environment state** — same flag, different rules/state in dev/staging/prod. **[MVP-1]** (data model already supports it)
- **Ordered rule list** — top-down eval, first match wins. **[MVP-1]**
- **Individual targeting** — pin a specific user ID to a variant before any rules. **[MVP-1]**
- **AND-of-conditions within a rule** — every condition must match. **[MVP-1]**
- **Reusable segments** — named saved condition group, referenced by rule. **[MVP-1]**
- **Negation operators** — "NOT in segment", "not equal", etc. **[MVP-1]**
- **Operators** — `in`, `notIn`, `equals`, `notEquals`, `contains`, `startsWith`, `endsWith`, `matchesRegex`, `gt/gte/lt/lte`, `before/after` (date), `semverGT/LT/EQ`. **[MVP-1]** for the first 9, **[MVP-2]** for date and semver.
- **Case-insensitive string match toggle** — per condition. **[MVP-2]**
- **Custom attribute types** — string, number, bool, array, date. **[MVP-1]**
- **Big-segment (list-based) targeting** — upload 100k+ user IDs without re-issuing config. **[nice-to-have]** (architecture: separate `segment_members` table + bloom filter on SDK).
- **Multi-context kinds** — eval against `user`, `org`, `device` separately. **[MVP-2]** (LD's flagship, Statsig calls it `unit type`).
- **Identity overrides per env** — direct mapping ID→variant in addition to the rule list. **[MVP-1]** (called individual targeting in LD; trivial: it's just a rule with `userId in [x]`).

### 2.3 Rollout

- **Percentage rollout, deterministic bucket** — MurmurHash3(flagKey + ":" + bucketBy) % 10000, compare to cumulative weights × 100. **[MVP-1]** — already pinned in CONTEXT §Bucketing.
- **Custom bucket-by attribute** — bucket by `orgId` instead of `userId` so whole org flips together. **[MVP-1]**
- **Multivariate weighted rollout** — N variants summing to 100. **[MVP-1]**
- **Kill switch** — env-scoped "off"; bypasses all rules; returns default. **[MVP-1]**
- **Scheduled rollout** — single change at a future timestamp ("turn on at 2026-06-01T14:00Z"). **[MVP-1]** — listed in CONTEXT scope.
- **Multi-step scheduled rollout** — array of `[time, percent]` steps. **[MVP-2]**
- **Prerequisite flags** — flag B's rules only evaluate if flag A is `on` and serving variant X. **[MVP-1]** — listed in CONTEXT scope.
- **Flag triggers (inbound webhook)** — unique URL that, when POSTed to, flips a flag. Used for PagerDuty integrations. **[MVP-2]**
- **Bootstrap snapshot** — SDK init payload so the first eval doesn't race the network. **[MVP-1]** (just expose `/sdk/v1/config` with ETag + gzip — already in API).

### 2.4 Lifecycle

- **Flag archive** — soft-delete; preserves audit history; hidden from default list. **[MVP-1]**
- **Stale flag detection** — server flags any `Flag` not evaluated for N days OR with a single static variant for M days. **[MVP-2]**
- **Code references** — CLI scans repo for `flag.bool("key")`, posts findings to API; UI shows file:line in flag detail. **[MVP-2]** (ship after MVP-1; the UI affordance is one tab on flag-detail).
- **Flag tags** — free-text tags; filter the list. **[MVP-1]**
- **Flag maintainer** — required `owner` user reference. **[MVP-2]**
- **Flag description, links, jira ID** — string fields on flag. **[MVP-1]** for description, **[MVP-2]** for jira/links.

### 2.5 Governance

- **Audit log** — immutable, append-only, paginated, filterable by actor/resource/action. **[MVP-1]** (model exists in CONTEXT).
- **Per-flag activity timeline** — same data, scoped query. **[MVP-1]**
- **Required change reason** — a non-empty `reason` string on every PATCH; surfaces in audit. **[MVP-1]**
- **Approval / change request workflow** — proposed change with `author`, `reviewers`, `status`, applied only after approve. **[MVP-1]** — CONTEXT lists "approval workflow (toggle protection)".
- **Roles** — `admin` and `member` are in CONTEXT. Add `viewer` (read-only) and `maintainer` (per-project admin). **[MVP-2]** for the extra two.
- **API tokens with scopes** — server vs client vs admin tokens, separately revocable. **[MVP-1]** (CONTEXT lists `kind: server|client|sdk`).
- **2FA on dashboard login** — TOTP for admin accounts. **[MVP-2]**
- **SSO (SAML or OIDC)** — for enterprise self-hosted. **[nice-to-have]**
- **SCIM provisioning** — push user lifecycle from IdP. **[nice-to-have]**

### 2.6 Integrations

- **Outbound webhooks** — POST JSON on flag.created/updated/toggled/deleted, segment changes, audit events. **[MVP-1]** (in CONTEXT scope).
- **Slack notification** — via webhook URL field. **[MVP-2]**
- **GitHub commit/PR linker** — store URL on flag, render as link. **[MVP-2]**
- **Datadog / OTLP event emit** — fire annotation when flag toggled. **[nice-to-have]**
- **REST API parity with UI** — every dashboard action is also an API call. **[MVP-1]** (already in API §).
- **Terraform provider** — IaC for flags & segments. **[nice-to-have]**
- **Import/export JSON** — full project dump and restore. **[MVP-2]**

### 2.7 SDK & evaluation

- **OpenFeature provider** — required by CONTEXT. **[MVP-1]**
- **Server-side SDK with local eval** — pulls config, evaluates locally. **[MVP-1]** (Go, JS, Python, Rust, Java in scope).
- **Client-side SDK with local eval** — browser; loads `core.wasm`. **[MVP-1]**
- **Server-side `/evaluate` endpoint** — for thin clients (e.g. shell scripts, embedded). **[MVP-1]**
- **Streaming updates (SSE)** — push config changes to live SDKs without poll. **[MVP-2]**
- **Polling fallback w/ ETag + 304** — default. **[MVP-1]**
- **Edge / Relay proxy** — single binary that fronts SDKs, caches config, accepts events. **[MVP-2]** (the backend itself can act as one in MVP-1).
- **Bootstrap payload** — embed the latest config in initial HTML so first eval is instant. **[MVP-2]**
- **OFREP (OpenFeature Remote Eval Protocol)** — standardised HTTP eval endpoint; one provider, many backends. **[MVP-2]**

### 2.8 Observability

- **Per-flag eval counter** — increment on every server eval; SDK reports counts in batched analytics POSTs. **[MVP-1]** (lightweight: just a `flag_eval_counters` table, append).
- **"Last evaluated" timestamp** — by env. **[MVP-1]**
- **Variant distribution chart** — count by variant per day. **[MVP-2]**
- **Built-in experiment stats engine** — Bayesian / freq, p-values. **[nice-to-have]** (out of scope per README — "no analytics suite").
- **Holdout groups** — exclude % from all experiments. **[nice-to-have]**

### 2.9 Admin / dashboard

- **Project list + create** — multi-project. **[MVP-1]**
- **Environment management** — add/rename/colour-code/reorder. **[MVP-1]**
- **Flag list with filters** — by env, tag, type, archived state, maintainer. **[MVP-1]**
- **Flag detail / targeting editor** — env tabs, rule list w/ DnD reorder, JSON preview, save. **[MVP-1]**
- **Segment editor** — same condition UI as flag rules. **[MVP-1]**
- **Audit log timeline** — global + per-resource. **[MVP-1]**
- **Settings** — users, API keys, webhooks, project. **[MVP-1]**
- **Bootstrap-password reset flow** — first-login password change. **[MVP-1]**
- **Search / cmd-K** — fuzzy across flags + segments. **[MVP-2]**
- **Dark mode** — Tailwind already supports it; one toggle. **[MVP-2]**
- **Early-access feature program** — public-facing list of in-progress features users can opt into. **[nice-to-have]** (PostHog-style; cute but niche).

---

## 3. MVP-1 cut

Constraints from `CONTEXT.md` that bound the cut: single Rust binary, single source-of-truth Go-WASM evaluator, SQLite default, no TypeScript, embedded UI, OpenFeature compliance, all SDK languages must use the same `core.wasm`. So features that require *new evaluator semantics* are expensive (any change ripples to every SDK), but features that are *server-only* (audit, approvals, scheduling, webhooks) are cheap.

### MVP-1 (this build) — opinionated list

Bucket A — already in `CONTEXT.md` scope, **keep as-is**:
1. Boolean + multivariate (string/number/JSON) flags.
2. Per-environment state, ordered rule list, AND-conditions, identity overrides.
3. Segments (reusable rule groups), referenced from flag rules.
4. Operators: `in`, `notIn`, `equals`, `notEquals`, `contains`, `startsWith`, `endsWith`, `matchesRegex`, `gt/gte/lt/lte`.
5. Custom attributes: string, number, bool, array.
6. Percentage rollout with `bucketBy` attribute, MurmurHash3 mod 10000.
7. Multivariate weighted rollouts.
8. Kill switch (env `enabled=false`).
9. Prerequisite flags.
10. Scheduled rollouts (single-step). Schedule a row, cron-like worker applies it.
11. Approval workflow: a `change_requests` table, one approver required for `prod` env writes (configurable per-env).
12. API keys per `(project, env, kind)`; bcrypted; one-time view.
13. Audit log (immutable, paginated, filter by actor/resource/action).
14. Roles: `admin`, `member`. (Defer `viewer` and `maintainer` to MVP-2.)
15. Outbound webhooks on `flag.toggled`, `flag.updated`, `flag.created`, `flag.deleted`, `segment.updated`, `audit.event`.
16. SDK config endpoint with ETag + gzip; server-side `/evaluate` endpoint.
17. OpenFeature provider in JS, Python, Java, Rust, Go SDKs.
18. Dashboard: flag list, flag detail (targeting editor), segment editor, env switcher, audit timeline, settings, bootstrap-password change.

Bucket B — **add to MVP-1** (small surface, large UX win, not yet in CONTEXT):
19. **Required change reason** on every flag PATCH (just a `reason` field surfaced in audit). Two-line backend change; meaningful for governance.
20. **Per-flag eval counters + last-evaluated timestamp**, surfaced in flag detail. SDKs already POST analytics; one extra `flag_eval_counters(flag_id, env_id, day, count)` table.
21. **Flag tags + filter on list view**. Tags stored in `flags.tags TEXT[]` (or JSON on SQLite). Cheap; users expect this.
22. **Identity (user) overrides table per env** as first-class UI separate from rules. (Internally still encoded as a rule of `userId in [...]`, but the UI shows a "Targeted users" section above the rule list — every product does this, and it confuses users to bury it.)
23. **Flag archive** as a state distinct from delete. Already in data model (`Flag.archived`); just expose UI + filter.

That's the MVP-1 superset. **Twenty-three concrete features.** Everything else slips.

### MVP-2 (next iteration)

24. Multi-step scheduled rollouts.
25. Streaming SDK updates (SSE).
26. Stale flag detection + warnings.
27. Code references CLI + UI tab.
28. `viewer` and `maintainer` roles.
29. Date / semver operators.
30. Multi-context kinds (`user` / `org` / `device`).
31. Bootstrap-payload helper (embed config in HTML).
32. Slack notification webhook preset.
33. Import/export JSON of a project.
34. Variant-distribution chart.
35. Search / cmd-K.
36. Dark mode toggle.
37. 2FA on dashboard login.
38. Flag triggers (inbound URL → flip).

### Deferred / nice-to-have

- Big-segment (list-based) targeting with bloom filters.
- Built-in experiment stats engine (Bayesian/Freq).
- Holdout groups.
- Session replay (out of scope; that's PostHog territory).
- SAML/OIDC SSO.
- SCIM.
- Terraform provider.
- Datadog/OTLP annotations.
- Early-access feature program UI.
- GraphQL API surface.

---

## 4. Key UX patterns

Every leading dashboard converges on the same five views; copying their layout reduces our design surface to zero.

### 4.1 Flag list

**Pattern (LaunchDarkly + Unleash + Flagsmith):** full-width table; left sidebar is project nav; top bar has env switcher (pill or dropdown). Columns: name + key, type icon, environment toggle pill (per env, clickable to flip), tags, last modified, maintainer. Top of table: search box, tag filter, environment selector, type filter, status filter (live/archived/stale), sort dropdown, "Create flag" CTA on the right.

LaunchDarkly: <https://launchdarkly.com/docs/home/flags/list>. The killer feature is the *opened environments*: you can pin >1 env column open and flip them side-by-side. Worth copying.

Unleash: <https://docs.getunleash.io/reference/projects>. Adds a "lifecycle" badge per flag (new, active, completed, archived).

Flagsmith: <https://docs.flagsmith.com/managing-flags/core-management>. Cards-not-rows, less dense; we should pick rows.

**Flagstone choice:** rows; one column per *opened* environment with a toggle pill that turns blue (slate/blue palette) when on. Tag filter chip row above the table. Search by key. "+ New flag" button top-right. Sticky header.

### 4.2 Flag detail (targeting editor)

**Pattern (LaunchDarkly):** tabs across the top: `Targeting` | `Variations` | `Settings` | `History` | `Code refs`. Inside Targeting: env tab strip pinned at top; below it a vertical stack of cards:
1. **Default rule** card at the bottom (always present).
2. **Targeted users** card at the top (individual ID overrides per variant).
3. **Custom rules** in between, ordered, drag-handle on left, "Add rule" button at bottom of stack.

Each rule card: description input, conditions (attribute + op + values), then "serve" — radio between "single variant" and "percentage rollout". Save-bar pins to bottom when dirty. Saving prompts for a *change reason* (when approval workflow is on, opens a change-request modal instead of saving directly).

LD docs: <https://launchdarkly.com/docs/home/flags/target-rules>, <https://launchdarkly.com/docs/home/flags/custom-rules>.

Unleash: <https://docs.getunleash.io/concepts/activation-strategies> (their model is "strategies" containing "constraints" — feels more abstract; LD's model is more discoverable).

ConfigCat: <https://configcat.com/docs/targeting/targeting-overview/> — flat list of `IF condition THEN value` rows; very approachable.

**Flagstone choice:** copy LD layout. Default at bottom. Targeted users at top. Drag-reorder middle rules. Save bar with required reason input.

### 4.3 Segment editor

**Pattern:** identical to the rule editor but without a "serve" section; just conditions. Most products show a "members preview" — rough estimate of how many identities currently match (only feasible if you have a user database; LD does it with their identified-contexts cache, Flagsmith does it with their identity store).

LD: <https://launchdarkly.com/docs/home/flags/segment-targeting>.

Unleash: <https://docs.getunleash.io/concepts/segments>.

**Flagstone choice:** identical condition editor, no member-count preview in MVP-1 (we don't store identities). Add it in MVP-2 if we add identity persistence.

### 4.4 Environment switcher

**Pattern:** dropdown in the top bar, with a coloured dot per env. Some (Flagsmith, ConfigCat) put the env switcher inline at the top of every flag's targeting card. LaunchDarkly's *opened environments* on the list view is the more powerful version.

**Flagstone choice:** top-bar dropdown for the global selected env; on the flag list, additional pinned-env columns (LD-style). On the flag detail page, env tab strip *and* the global dropdown are in sync.

### 4.5 Audit log

**Pattern (LaunchDarkly + Unleash):** reverse-chronological list. Each entry: avatar, actor name, verb-noun summary ("turned on `feature.checkout-v2` in `production`"), timestamp, environment chip, expand caret to show diff (JSON before/after).

Filters: actor, resource type, resource ID, action, env, date range. Export CSV.

LD: <https://launchdarkly.com/docs/api/audit-log>. Unleash: <https://docs.getunleash.io/reference/event-log>.

**Flagstone choice:** list with avatar + summary, click to expand for JSON diff. Filter row at top. CSV export = MVP-2.

### 4.6 Approval / change-request flow

**Pattern (LaunchDarkly + Unleash):** when approval is required, the Save button changes label to "Request change". Modal: title, comment, reviewer dropdown. Pending CR shows a yellow banner on the flag detail. Approver opens the CR, sees the diff, has Approve / Reject / Comment buttons. On approve, the change applies and emits an audit entry that links to the CR.

Unleash: <https://docs.getunleash.io/reference/change-requests>. LD: <https://docs.launchdarkly.com/home/feature-workflows/approvals>.

**Flagstone choice:** model `ChangeRequest(id, flag_id, env_id, actor, reviewer, before_jsonb, after_jsonb, status[pending|approved|rejected], comments_jsonb, applied_at)`. UI banner + dedicated `/change-requests/:id` page.

---

## 5. Risks & footguns

Each entry: what can go wrong and how Flagstone should defuse it. These are domain pitfalls every vendor's eng blog warns about — we should bake the mitigations in from the start, not retrofit.

1. **Bucketing reshuffle when weights change.** If a flag goes from `{A:50, B:50}` to `{A:60, B:40}`, naive bucketing reassigns ~10% of users from B to A *and* shifts boundaries for everyone. Mitigation: cumulative bucket boundaries from one end; users on `A` boundary stay on A. CONTEXT pins MurmurHash3 mod 10000 — good. Also, **never change `bucketBy` without warning the user**; it invalidates every assignment. Surface a confirm modal.

2. **Hash-seed change = global rebucket.** If we ever migrate hash algorithm (or even seed), every user lands in a different bucket. Therefore: lock the seed and algorithm in the WASM core; bump SDK major version if it ever changes; never change it implicitly.

3. **Prerequisite cycles.** Flag A requires B, B requires A. Eval would loop. Mitigation: detect cycles at *flag save* time (DFS in the prereq DAG; reject the save). Also cap depth to e.g. 16 at eval time as belt-and-braces.

4. **Kill-switch latency.** If the SDK polls every 60s, your "instant kill" is up to 60s slow. Mitigation: document the SLA; offer SSE streaming in MVP-2; let the customer set poll interval down to 10s. For *truly* instant, the server-side `/evaluate` endpoint is always live.

5. **Inconsistent eval across SDK languages.** The whole point of the `core.wasm` mandate. Risk: one SDK rolls its own conditions. Mitigation: SDKs *only* expose `eval(flagKey, ctx) → variant`; the loop, the rule walk, the bucketing all live in `core-go`. Per-SDK only: HTTP fetch, JSON parse of context, OpenFeature wrapper. Add a CI test that runs the *same* `(rules, context)` fixtures against every SDK and asserts identical output.

6. **Context attribute drift.** Server uses `userId`; client SDK sends `user_id`. Result: rules silently miss. Mitigation: case-sensitive attribute matching, but normalize at the API boundary; document the canonical names; eval engine returns `reason: "MISSING_ATTRIBUTE"` so SDK consumers can debug.

7. **GDPR / PII in user attributes.** Every "trait" passed to `/evaluate` is potentially PII (email, IP, name). Server-side eval logs this if you're not careful. Mitigation: do **not** persist evaluation contexts; only persist aggregate counters keyed by `(flag, env, day)`. For audit log, store the *change*, not the *evaluator input*. Document that custom attributes are processed but never stored.

8. **API-key leakage.** Public client keys are visible in browser bundles by design; server keys must not be. Mitigation: SDK key prefix (`flg_sk_` vs `flg_ck_`) makes accidental misuse loud; also, server keys carry a `kind: server` flag and the `/sdk/v1/config` endpoint refuses to issue server-side rules to a client key.

9. **Bootstrap-admin race.** Two parallel `cargo run` instances on first boot both generate a password. Mitigation: do the bootstrap inside a single transaction with `INSERT … WHERE NOT EXISTS`. Print only on success.

10. **Audit log gap on crash.** If the server crashes between performing a flag change and writing the audit row, you've lost the entry. Mitigation: write audit log in the *same* transaction as the change. SQLite + sqlx transaction handles this trivially; use it.

11. **Approval bypass via API.** UI requires approvals; an admin hits the REST API directly and skips. Mitigation: approval is enforced server-side; UI never sees a "skip approval" path. Admin CAN bypass only if explicitly granted `approval:bypass` permission, which surfaces in audit.

12. **Schedule worker double-fire.** If the scheduled-change worker runs in two replicas, the change applies twice. Mitigation: row-level lock + `applied_at IS NULL` guard inside a transaction; idempotent. (For MVP-1 we run a single-instance worker inside the binary.)

13. **Webhook retries hammering downstream.** A failing webhook receiver gets the same event every minute for a year. Mitigation: exponential backoff, max 8 retries over 24h, then mark `dead`. Surface per-webhook failure count in settings.

14. **Stale data after rule change.** SDKs use ETags; if a CDN caches stale, users get old rules. Mitigation: `Cache-Control: no-cache` (must revalidate); rely on `If-None-Match` 304s for bandwidth, not on TTL.

15. **Prerequisite + scheduled change.** Schedule turns flag A on at T; flag B requires A. If the scheduler doesn't run, B silently stays "off". Mitigation: explicit eval reason `PREREQUISITE_FAILED`, surfaced in SDK return value, so consumers can debug.

16. **Multi-tenant tenant-id leak.** A misconfigured rule with `attribute=tenantId` against a static value can leak between tenants if the dashboard shares projects. Mitigation: project is the tenant boundary; API keys are project-scoped; cross-project queries are server-side rejected.

17. **JSON variant size.** A 5MB JSON variant in SDK config bloats every fetch. Mitigation: cap variant payload at 256KB at the API layer with a clear error.

18. **Clock skew on scheduled changes.** Server in UTC, user picks "11pm tomorrow" in their browser TZ. Mitigation: API takes ISO-8601 with TZ; UI shows both local and UTC.

---

## 6. v2 backlog — competitor parity (post-MVP-1)

This section is the running gap-list between **what shipped in MVP-1** and **what at least one mainstream competitor offers**. Each item is tagged `[v2]` (planned next), `[v3]` (explicitly out-of-scope for now), or `[in-flight]` (active branch). Numbering picks up from §3.

### Governance & access

- 39. `[in-flight]` **Custom RBAC roles** with per-resource (read/write/update/delete) permissions; users *deactivated*, never deleted. Replaces the flat `admin`/`member` enum in §3 (#14). Hooks already wired in `frontend/src/lib/queries-admin.js` (`useRoles`, `useUserRoles`, `useAssignRole`); backend tables `roles` + `role_permissions` + `user_roles` and middleware policy check still pending.
- 40. `[in-flight]` **API keys as a first-class principal.** A `flg_sk_*` key should be authorisable to drive dashboard-style mutations (create/update/archive flag, edit env, etc.), not just SDK eval. Same RBAC policy as #39; expose a per-key "Access" tab in the UI. Couples to #39 — should ship together.
- 41. `[v2]` **2FA / MFA** on dashboard login (TOTP). Common in every paid plan; missing entirely.
- 42. `[v3]` **OAuth / SSO** — Google, GitHub, Okta, Azure AD, SAML. Out of MVP per `docs/SPEC.md`; required before enterprise tier.
- 43. `[v2]` **Webhook secret rotation** (`POST /webhooks/:id/rotate-secret`). Today the secret is set at create time and never rotated.
- 44. `[v2]` **Compliance basics:** dashboard session timeout, force-logout-all, IP allow-list per project.

### Discoverability & lifecycle

- 45. `[v2]` **Stale-flag detection UI.** `flag_eval_stats.last_evaluated_at` is already collected; surface "flags untouched for 90+ days" as a triage view with one-click archive.
- 46. `[v2]` **Code-references scanner** (LaunchDarkly's `ld-find-code-refs` pattern). CLI walks a repo, posts `(flag_key, file, line)` to the backend, dashboard shows usage. Powers dead-flag cleanup.
- 47. `[v2]` **Flag owner / maintainer field.** Required on every flag with mention support so the dashboard knows who to ping when a flag goes stale or fails.
- 48. `[v2]` **Project archive** as a state distinct from delete (we have flag-archive, not project-archive).
- 49. `[v2]` **Flag templates / archetypes** — pre-baked configurations for common shapes ("kill switch", "permission flag", "operational flag", "experiment").
- 50. `[v2]` **Flag pin / favourite** + a "My flags" filter on the list view.

### Targeting & evaluation

- 51. `[v2]` **Built-in geo-IP targeting.** We accept a `country` attribute today but the customer has to populate it from their own MaxMind/etc. lookup. Bake the lookup into the backend so a context with just `ipAddress` resolves country/region.
- 52. `[v2]` **Holdout groups / mutually-exclusive experiments** (Statsig pattern). Adjacent to prerequisites but not the same.
- 53. `[v2]` **Multi-context kinds** (`user` / `org` / `device` / `request`) — separate keys for each in the eval context, so an experiment can bucket on org-id while targeting still works on user-id. Currently flat.
- 54. `[v2]` **Replay simulator** — paste a context payload into the flag detail page, see which variant it would receive and which rule matched. Huge debugging win.
- 55. `[v2]` **Identity aliasing** — anonymous user → authenticated user mapping so eval results stay stable across login.
- 56. `[v2]` **Real-time push to SDKs** (SSE / WebSocket). Today the SDK polls every 30 s with `If-None-Match`. Competitors push within seconds.

### Operations

- 57. `[v2]` **Bulk operations** — bulk archive / bulk tag / bulk re-target across selected rows.
- 58. `[v2]` **Import / export** of project config as JSON or YAML. Required for GitOps and for moving between dev/staging/prod environments.
- 59. `[v2]` **Environment cloning** — copy all flag rules from `staging` into `prod` in one shot.
- 60. `[v2]` **Multi-step scheduled rollouts** (already in §3 #24 as MVP-2). Today scheduled-rollouts is single-step.
- 61. `[v3]` **Multi-region edge eval.** Cloudflare-Worker-style PoPs around the world. Out of scope for the single-binary thesis.
- 62. `[v3]` **Mobile SDKs** — iOS (Swift) and Android (Kotlin). Out of MVP per `docs/SPEC.md`.

### Integrations

- 63. `[v2]` **Native Slack / Teams / Discord apps** that post into channels and accept slash commands (e.g. `/flagstone toggle dark-mode prod off`). We have webhooks today; that's the building block but not the integration.
- 64. `[v2]` **Native ticket integrations** — Linear / Jira / GitHub. Attach a flag to a ticket; auto-close on archive.
- 65. `[v2]` **Terraform provider** — power users expect at least one IaC option.
- 66. `[v2]` **GraphQL API surface** alongside REST (already noted in §3 deferred).
- 67. `[v3]` **Datadog / OTLP annotations** on flag changes.

### Dashboard polish

- 68. `[in-flight]` **Global search** (`⌘K`). The cmdk palette is wired in the frontend but the backend `GET /api/v1/search?q=` doesn't exist; today the palette shows a "backend not reachable" hint.
- 69. `[v2]` **Sticky sidebar.** Currently scrolls with body. Trivial CSS fix.
- 70. `[v2]` **Humanise error messages** across every page — friendly copy keyed on `err.code` instead of dumping `err.message`.
- 71. `[v2]` **In-app notifications** — bell-icon + unread count for "your pending change was approved/rejected", "your flag was reverted", etc.
- 72. `[v2]` **Email digest / alerts** — daily or weekly summary of flag changes for stakeholders.
- 73. `[v2]` **Flag history visualiser** — render audit `before/after` as a side-by-side diff instead of raw JSON.
- 74. `[v2]` **Variant-distribution chart** (already in §3 #34 as MVP-2). Histogram of bucket assignments over time.
- 75. `[v2]` **Per-flag eval counters & live tail** as a panel on the flag detail page.
- 76. `[v2]` **Onboarding wizard** — first-run experience that creates a sample flag, sample API key, and walks through one toggle.
- 77. `[v2]` **Comments / annotations on flags** (LaunchDarkly's flag-level discussion threads).
- 78. `[v2]` **Dark-mode toggle** (already in §3 #36). Theme tokens are dual-mode; just needs the toggle wiring polished.

### Experimentation

- 79. `[v3]` **A/B experiment construct** — variant assignment + metric ingest + significance UI. Out of scope per `docs/SPEC.md`; closes the gap with LaunchDarkly Experimentation, Statsig, GrowthBook.
- 80. `[v3]` **Holdout / mutually-exclusive experiments** (Statsig). Mentioned at #52 as a v2 candidate; the *experiment-grade* version belongs in #79's package.

### Already shipped during the autonomous follow-up loop (for reference, not backlog)

§3 #14 partially shipped (admin/member only); §3 #19 (change reason), #20 (eval counters), #21 (tags + filter), #22 (identity overrides), #23 (flag archive), #25 (SSE — *not yet*, still polling), #35 (search palette wired UI-only), #37 (2FA — *not shipped*) — see [docs/UAT_REPORT.md §"Fixes since UAT"](UAT_REPORT.md) for the closed list.

---

## 7. References

- LaunchDarkly: targeting rules <https://launchdarkly.com/docs/home/flags/target-rules>; segments <https://launchdarkly.com/docs/home/flags/segment-targeting>; rule-based segments <https://launchdarkly.com/docs/home/flags/rule-based-segments>; approvals <https://docs.launchdarkly.com/home/feature-workflows/approvals>; scheduled changes <https://launchdarkly.com/docs/home/releases/scheduled-changes>; flag prerequisites <https://launchdarkly.com/docs/home/flags/prereqs>; flag triggers <https://launchdarkly.com/docs/home/releases/triggers>; flag list <https://launchdarkly.com/docs/home/flags/list>; client/server/edge SDKs <https://docs.launchdarkly.com/sdk/concepts/client-side-server-side/>; tags <https://launchdarkly.com/docs/home/account/tags>.
- Unleash: feature flags <https://docs.getunleash.io/concepts/feature-flags>; activation strategies <https://docs.getunleash.io/concepts/activation-strategies>; strategy variants <https://docs.getunleash.io/concepts/strategy-variants>; segments <https://docs.getunleash.io/concepts/segments>; change requests <https://docs.getunleash.io/reference/change-requests>; projects <https://docs.getunleash.io/reference/projects>; gradual rollout guide <https://docs.getunleash.io/guides/gradual-rollout>; bucketing analysis <https://www.getunleash.io/blog/hashing-it-right-solving-a-gradual-rollout-puzzle>; security & compliance <https://docs.getunleash.io/feature-flag-tutorials/use-cases/security-and-compliance>; release notes <https://docs.getunleash.io/release-notes>.
- Flagsmith: identities <https://docs.flagsmith.com/flagsmith-concepts/identities>; segments <https://docs.flagsmith.com/basic-features/segments>; flag management <https://docs.flagsmith.com/managing-flags/core-management>; data model <https://docs.flagsmith.com/flagsmith-concepts/data-model>; SDK list <https://docs.flagsmith.com/clients/>.
- ConfigCat: targeting overview <https://configcat.com/docs/targeting/targeting-overview/>; percentage options <https://configcat.com/docs/targeting/percentage-options/>; flag evaluation <https://configcat.com/docs/targeting/feature-flag-evaluation/>; proxy <https://configcat.com/docs/advanced/proxy/proxy-overview/>; stale flags <https://configcat.com/blog/identify-and-remove-zombie-flags-in-configcat/>; canary releases <https://configcat.com/blog/2024/01/16/using-configcat-for-staged-rollouts-and-canary-releases/>.
- PostHog: feature flags <https://posthog.com/docs/feature-flags>; creating flags <https://posthog.com/docs/feature-flags/creating-feature-flags>; testing <https://posthog.com/docs/feature-flags/testing>; experiments <https://posthog.com/docs/experiments/creating-an-experiment>; cleaning up stale flags <https://posthog.com/docs/feature-flags/cleaning-up-stale-flags>; early access feature management <https://posthog.com/docs/feature-flags/early-access-feature-management>; session replay <https://posthog.com/docs/session-replay>.
- Statsig: feature flags overview <https://docs.statsig.com/feature-flags/overview>; gate rule criteria <https://docs.statsig.com/feature-flags/conditions>; flag lifecycle <https://docs.statsig.com/feature-flags/feature-flags-lifecycle>; holdouts <https://docs.statsig.com/holdouts/>; gates vs experiments <https://docs.statsig.com/guides/featureflags-or-experiments>; SDK eval blog <https://www.statsig.com/blog/evaluating-feature-gates-in-the-statsig-sdk>; cleanup tips <https://www.statsig.com/perspectives/tips-for-unused-feature-flag-clean-up>.
- GrowthBook: feature flags <https://docs.growthbook.io/app/features>; feature flag fundamentals <https://docs.growthbook.io/features/basics>; feature flag experiments <https://docs.growthbook.io/feature-flag-experiments>; visual editor <https://docs.growthbook.io/app/visual>; JS SDK <https://docs.growthbook.io/lib/js>; running experiments <https://docs.growthbook.io/experiments>.
- OpenFeature: provider spec <https://openfeature.dev/specification/sections/providers/>; flag eval API <https://openfeature.dev/specification/sections/flag-evaluation/>; evaluation context <https://openfeature.dev/specification/sections/evaluation-context/>; hooks <https://openfeature.dev/specification/sections/hooks/>; OFREP OpenAPI <https://openfeature.dev/docs/reference/other-technologies/ofrep/openapi/>.
- Comparison & landscape: PostHog round-up <https://posthog.com/blog/best-feature-flag-software-for-developers>; Unleash pricing comparison <https://www.getunleash.io/blog/feature-flag-tools-which-should-you-use-with-pricing>; ConfigCat alternatives <https://configcat.com/blog/top-eight-launchdarkly-alternatives/>; Flagsmith alternatives <https://www.flagsmith.com/blog/launchdarkly-alternatives>; FlagShark open-source compare <https://flagshark.com/blog/open-source-feature-flag-tools-compared-2026/>; Amplitude best-of <https://amplitude.com/compare/best-feature-flag-tools>.
- Bucketing math: Optimizely <https://docs.developers.optimizely.com/feature-experimentation/docs/how-bucketing-works-feature-experimentation>; GO Feature Flag <https://gofeatureflag.org/docs/configure_flag/rollout-strategies/percentage>; Amplitude eval <https://amplitude.com/docs/feature-experiment/implementation>.
- Stale flags & code refs: Reflag overview <https://reflag.com/blog/automated-feature-flag-cleanup>; Harness stale flags <https://developer.harness.io/docs/feature-flags/use-ff/ff-creating-flag/manage-stale-flags/>; FlagShark cleanup <https://flagshark.com/blog/best-feature-flag-cleanup-tools-2026/>.
