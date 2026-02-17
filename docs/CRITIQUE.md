# Principal Engineer Critique: DevFlow Dashboard Architecture

Risks, bottlenecks, and improvements for the current design. Assumes scale: thousands of teams, millions of GitHub/GitLab events/day, multi-tenant SaaS, SOC2 aspirations.

---

## 1. Executive Summary

The foundation is solid: clear tenant model, RBAC in Convex, no secrets in the schema, and good separation of auth vs authorization. The main gaps are: **event/analytics scale is not yet designed**, **no Clerk sync implemented** (so auth can fail at first login), **error and audit discipline is inconsistent**, and **org delete is a data-integrity risk**. Below: risks, then bottlenecks, then prioritized improvements.

**Implemented (industry-standard, low-risk):** Structured errors (`convex/lib/errors.ts`), generic 403 messages (no role leak), integration ownership validation in `projects.create`, audit log append called from org/project mutations, org delete guarded (no orphans: requires no projects/integrations, then deletes invitations + memberships + org), projects list pagination (`.take(limit)` default 50).

---

## 2. Risks

### 2.1 Security & Auth

| Risk | Severity | Description |
|------|----------|-------------|
| **User/org not in Convex on first load** | High | If Clerk webhooks are not implemented, a new user or new org has no row in `users` or `organizations`. `getCurrentUser()` returns null and every protected path fails. Invited users may never see the app until a webhook is added and backfilled. |
| **Auth error messages leak role info** | Medium | `requireOrgRole` throws "Current role: viewer" and "requires one of [admin, owner]". That tells an attacker their exact role. Prefer a generic "Forbidden" in production and log the real reason server-side. |
| **No rate limiting** | Medium | Convex has no built-in rate limit. A compromised token or buggy client could hammer mutations (e.g. project create, audit append). Need strategy: Convex usage limits, or a gateway, or per-org quotas in app logic. |
| **Invitation token in DB** | Low–Medium | `invitations.token` is stored plain. If DB is exfiltrated, tokens are usable until expiry. Prefer storing a hash and comparing; or short-lived tokens + refresh. |

**Recommendation:** Implement Clerk user/org/membership webhooks and a lazy-sync fallback (create user/org on first access if missing). Introduce a small `errors.ts` that throws a `ForbiddenError` with a generic message and a stable code; log details only server-side.

---

### 2.2 Data Integrity & Consistency

| Risk | Severity | Description |
|------|----------|-------------|
| **Org delete cascades nothing** | High | `organizations.remove` deletes the org row only. Memberships, projects, integrations, invitations, audit logs still reference the deleted org id. Convex may allow orphaned refs; reads that join or filter by org will behave oddly. Either cascade delete (or soft-delete) in a single transaction, or forbid delete until all children are removed. |
| **No uniqueness enforced at DB level** | Medium | Slug uniqueness (org, project) and (orgId, userId) for memberships are enforced in application code. Two concurrent mutations can both pass the "existing" check and both insert. Convex has no unique constraints. Need idempotency (e.g. slug in idempotency key) or a single "reserve slug" mutation that does check-then-insert in one flow. |
| **Integration ownership not validated on project create** | Medium | `projects.create` takes `orgId` and `integrationId` but does not verify that the integration belongs to that org. A client could pass another org’s integration and create a project that "belongs" to the wrong org for joins/webhooks. |

**Recommendation:** Before org delete: either run a scheduled job that soft-deletes org + all children, or require explicit "delete all projects/integrations first" and then delete org + memberships + invitations + audit in one mutation (or document that Convex will reject if you add FKs later). On project create, load integration and enforce `integration.orgId === args.orgId`. For slug uniqueness, consider a dedicated "reserveSlug" mutation or accept rare races and handle conflict on insert.

---

### 2.3 Compliance & Observability

| Risk | Severity | Description |
|------|----------|-------------|
| **Audit log not written by mutations** | High | RBAC and DATA_MODEL assume audit events for sensitive actions. None of the current mutations (org update, project create/update/remove) write to `auditLogs`. You cannot answer "who deleted this project?" or "who changed org settings?" for SOC2. |
| **No structured error codes** | Medium | Throws use free-form strings. Clients and monitoring cannot reliably distinguish "not found" vs "forbidden" vs "conflict". Hard to tune alerts and UX. |
| **PII in audit metadata** | Medium | If you later put email or name in `auditLogs.metadata`, retention and access become a compliance concern. Prefer actorId + resourceType + resourceId; resolve identity only when needed. |

**Recommendation:** Add an `auditLog.append` internal mutation and call it from every sensitive mutation (org update/delete, project create/update/delete, member change, integration connect/disconnect). Introduce error classes or codes (e.g. `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`) and document them; use generic messages in responses. Keep audit metadata to non-PII identifiers.

---

### 2.4 Operational & Dependency

| Risk | Severity | Description |
|------|----------|-------------|
| **Clerk webhook ordering** | Medium | If user.created fires before organizationMembership.created, you may try to create a membership for a user that does not exist yet in Convex. Need idempotent handlers and possibly "create user/org if missing" when processing membership. |
| **Token storage undefined** | Medium | Schema and docs say "Convex secret or external vault" for OAuth tokens. No implementation. Without it, integrations cannot call GitHub/GitLab; the product is blocked. |
| **No health or readiness signal** | Low | Hard to know if Convex + Clerk are healthy from a single endpoint. Useful for load balancers and runbooks. |

**Recommendation:** In webhook handlers, upsert user/org by Clerk id on first reference (create if not found). Decide and implement token storage (Convex env per integration, or vault + action that fetches token). Add a minimal `api/health` or Convex HTTP action that checks auth config and DB reachability.

---

## 3. Bottlenecks (Scale)

### 3.1 Event Ingestion ("Millions of events daily")

The current schema has **no event tables**. All design is identity + configuration (orgs, users, projects, integrations). So:

- **Bottleneck:** You cannot ingest millions of GitHub/GitLab events into Convex without a concrete design. A single `events` table with one doc per event will hit document count and read/write limits; unbounded `.collect()` on it will be slow and expensive.
- **Query cost:** Real-time DORA/velocity requires either heavy aggregation at read time (expensive, slow) or materialized tables updated by workers (needs design: who writes, idempotency, backfill).

**Recommendation:** Design event pipeline explicitly: (1) ingestion table(s) keyed by `(orgId, projectId?, externalEventId)` for idempotency; (2) retention (e.g. 90 days hot in Convex, then archive); (3) aggregation strategy (scheduled Convex jobs or actions that read events and write to `metrics_*` or `dora_*` tables); (4) indexes for time-bounded and org-scoped reads. Consider Convex limits (doc size, function duration) and whether a subset of events (e.g. only PR merged, deploy) should be in Convex and the rest in external analytics.

---

### 3.2 Audit Log Growth

`auditLogs` is append-only and indexed by `orgId` and `(orgId, createdAt)`. At thousands of orgs and many actions per day:

- **Bottleneck:** Table grows without bound. Time-bounded queries are efficient only if you always use `by_org_creation_time` with a narrow window; broad "last 90 days" per org can still be large. No retention or archival is implemented.
- **Pagination:** Doc says "use pagination" but current code doesn’t; if the UI requests "all audit events for org," a single `.collect()` will eventually time out or exceed limits.

**Recommendation:** Enforce time bounds and pagination in the audit query (e.g. max 90 days, page size 50). Document retention policy (e.g. 1 year in Convex) and plan for archival to cold storage; add a scheduled job to delete or export old rows.

---

### 3.3 List Queries Without Pagination

`listByOrg` (projects), `listMyOrgs` (memberships then orgs), and "members of this org" in the doc use `.collect()`. For a large org (hundreds of projects or members):

- **Bottleneck:** Single query returns everything; latency and memory grow. Convex has limits on response size and function duration.

**Recommendation:** Add cursor-based pagination (or `.take(n)` with offset) for list endpoints. Frontend and mobile should request pages, not full lists. Document max page size (e.g. 100).

---

### 3.4 Invitations "Pending" Filter

DATA_MODEL suggests filtering invitations by `acceptedAt === undefined` with `.filter()`. That scans all invitations for the org.

- **Bottleneck:** As invitations grow (e.g. many invites over time), the scan gets slower. Filter doesn’t use the index.

**Recommendation:** Add a `status` field (`pending` | `accepted` | `expired`) and an index `by_org_status`, or an index that includes a short-lived "pending" window so you can query a bounded set.

---

## 4. Improvements (Prioritized)

### P0 – Unblock and secure

1. **Implement Clerk sync** — *Not yet done.*
   - Add Convex HTTP (or Next API) route for Clerk webhooks; internal mutations for user/org/membership upsert and delete.
   - Add lazy sync: in `getCurrentUser`, if identity exists but user is missing, create user from JWT (and optionally fetch from Clerk API in an action). Same for org on first membership access.

2. **Validate integration belongs to org** — *Done.*
   - In `projects.create`, load integration by `args.integrationId` and throw if `integration.orgId !== args.orgId`.

3. **Audit sensitive actions** — *Done.*
   - Created `auditLogs.append` internal mutation (orgId, actorId, action, resourceType, resourceId, metadata, createdAt).
   - Called from organizations.updateSettings, organizations.remove, projects.create/update/remove.

4. **Fix org delete** — *Done.*
   - Org delete now fails with CONFLICT if org has any projects or integrations. Then deletes invitations, memberships, writes audit entry, and deletes org. No orphans.

### P1 – Production readiness

5. **Structured errors** — *Done.*
   - Added `convex/lib/errors.ts`: `NotFoundError`, `ForbiddenError`, `ConflictError`, `UnauthorizedError` with stable `code` and generic `message`. Used in auth helpers and org/project mutations.

6. **Don’t leak role in 403** — *Done.*
   - `requireOrgRole` / `requireMinOrgRole` / `requireMembership` now throw `ForbiddenError()` with generic message only.

7. **Pagination** — *Partially done.*
   - `projects.listByOrg` now accepts optional `limit` and uses `.take(limit ?? 50)` (max 100). Cursor-based pagination and audit/members list pagination still to do.

8. **Token storage** — *Not yet done.*
   - Implement at least one path: e.g. Convex env vars per integration (e.g. `INTEGRATION_<id>_TOKEN`) or a single encrypted blob in a secret, with actions that fetch by integration id and call GitHub/GitLab.

### P2 – Scale and maintainability

9. **Event pipeline design**
   - Write a short design doc: event table(s), idempotency key, retention, aggregation jobs, and how DORA/velocity queries read from materialized data.

10. **Audit retention**
    - Define retention (e.g. 90 days hot). Add a scheduled job to delete or export older audit rows; optionally archive to S3/GCS.

11. **Invitations index**
    - Add `status` (or equivalent) and index for "pending by org" to avoid full scan.

12. **Rate limiting strategy**
    - Document: rely on Convex plan limits, or add per-org counters and reject when over threshold in critical mutations.

---

## 5. What’s Working Well

- **Tenant and RBAC model:** Org-scoped data + membership + permission helpers are clear and consistent.
- **No secrets in schema:** Good for SOC2 and audits.
- **Index design:** Hot paths use indexes; doc explains access patterns.
- **Single schema and shared lib:** Reduces drift and duplication.
- **DDD-style layout:** Domain folders and permission constants will scale with team size.
- **Clerk vs Convex split:** Identity in Clerk, authorization in Convex is the right boundary.

---

## 6. Summary Table

| Area | Risk level | Main issue | Top action |
|------|------------|------------|------------|
| Auth / sync | High | No webhooks or lazy sync | Implement Clerk webhooks + lazy user/org create |
| Data integrity | High | Org delete orphans refs; project create doesn’t check integration | Cascade or soft-delete org; validate integration.orgId |
| Audit / SOC2 | High | No audit writes | Add audit append and call from all sensitive mutations |
| Errors | Medium | No codes; role leaked in 403 | Structured errors + generic 403 message |
| Event scale | High | No event model | Design event tables, retention, aggregation |
| Audit scale | Medium | Unbounded growth | Time bounds, pagination, retention job |
| Lists | Medium | No pagination | Add cursor/offset pagination to list APIs |
| Token storage | Medium | Not implemented | Implement one concrete token path for integrations |

This critique should be used in design reviews and sprint planning to close gaps before they become incidents or rework.

---

## 7. Analytics & Webhook Pipeline (Post–Event Model)

After adding `repoEvents`, `projectDailyMetrics`, aggregation cron, and `deployments` / `developerDailyMetrics` tables, the following risks and improvements apply.

### 7.1 Risks

| Risk | Severity | Description |
|------|----------|-------------|
| **Invalid date in aggregation** | Medium | `aggregateProjectDay(projectId, date)` accepts any string. Malformed or non-UTC dates (e.g. `"2025-02-30"`) can produce wrong day bounds or NaN. |
| **Mutation document limits** | High | Convex: **documents written ≤ 16,000** per mutation; **documents scanned ≤ 32,000**. A single project-day with 20k+ events would exceed write limit when marking all events aggregated. |
| **Action timeout / runaway run** | Medium | `runAggregation` runs one mutation per (projectId, date). A large batch (e.g. 100 distinct days) can hit action timeout (10 min) or Convex concurrency. |
| **Webhook body unbounded** | Medium | HTTP handler reads `request.text()` with no size limit. A very large or malicious payload could cause OOM or hit function limits. |
| **Error message leakage in DB** | Low–Medium | `markFailed(deliveryId, err.message)` stores raw error in `githubWebhookDeliveries.errorMessage`. Stack traces or internal IDs could be persisted and exposed in dashboards. |
| **Project lookup without index** | Low | `listProjectsByIntegrationAndRepo` uses `by_integration` + `.filter("externalId")`, which can scan many projects per integration. |

### 7.2 Bottlenecks

- **Aggregation:** One mutation per (projectId, date) is sequential in the action; many days per run increase latency and timeout risk.
- **Single-day mutation:** Loading and patching all events for one day in one mutation hits document write limit for very active repos.

### 7.3 Implemented (Industry-Standard)

1. **Date validation** — `aggregateProjectDay` validates `date` as `YYYY-MM-DD`; invalid format throws before any DB work.
2. **Caps for Convex limits** — `MAX_EVENTS_PER_DAY` (15,000): aggregation reads and marks at most that many events per (projectId, date) per run; days with more are partially aggregated and logged. `MAX_DAYS_PER_RUN` (25): action processes at most 25 distinct (projectId, date) per run to avoid timeout and steady progress.
3. **Webhook body size** — HTTP handler rejects payloads over 1 MiB (Content-Length check when present, then body length after read); returns 413.
4. **Error sanitization** — `markFailed` stores a sanitized message (truncated, no newlines); detailed error logged server-side with `[DevFlow]` prefix.
5. **Structured logging** — Aggregation logs `[DevFlow] aggregation` with processed/daysUpdated; webhook failure logs reason without PII.
6. **Index for project lookup** — `projects` index `by_integration_external_id` (integrationId, externalId); `listProjectsByIntegrationAndRepo` uses it for O(1) lookup.

---

## 8. Frontend & Analytics Dashboard

### 8.1 Risks

| Risk | Severity | Description |
|------|----------|-------------|
| **Invalid date range when changing one field** | Low | Changing only "from" or "to" can leave from > to (e.g. to=2025-01-01, user sets from=2025-02-01). Backend returns null; UX is confusing. |
| **Unbounded projectIds in API** | Medium | Client can send hundreds of project IDs in URL or query args; dashboard queries do one `ctx.db.get` per id. No cap on array length. |
| **Analytics nav visible without permission** | Medium | Sidebar shows "Analytics" to all org members. Users without ANALYTICS_VIEW see the link, open the page, and get empty/null data. Nav should reflect RBAC. |
| **No error boundary** | Low | If a dashboard query or component throws, the whole analytics page can crash. |
| **Select missing accessible label** | Low | Projects dropdown has a visual label but no `id`/`htmlFor` association for screen readers. |

### 8.2 Implemented (Industry-Standard)

1. **Date range clamp** — When updating "from" or "to", the other is clamped so start ≤ end (e.g. if from > to, set to = from).
2. **Cap projectIds** — Dashboard queries (`getOrgMetricsSummary`, `getOrgDeveloperBreakdown`, `getOrgRecentDeployments`) cap `projectIds` at 50; excess IDs are ignored.
3. **Nav by permission** — New query `organizations.getOrgNavPermissions(orgSlug)` returns `{ canViewAnalytics, … }`. Sidebar hides Analytics when `!canViewAnalytics`.
4. **Error boundary** — Analytics content wrapped in an error boundary with a fallback message and retry.
5. **Accessibility** — Projects select has `id="analytics-projects"` and label `htmlFor="analytics-projects"`.

---

## 9. Logging, Config, and Input Validation

### 9.1 Risks

| Risk | Severity | Description |
|------|----------|-------------|
| **Logger payload overwrites level/event** | Low | If callers pass `level` or `event` in payload, spread could overwrite the intended level/event and break filtering or alerting. |
| **Retention job has no heartbeat** | Low | When retention deletes 0 rows, nothing was logged; monitoring cannot distinguish "job ran, nothing to delete" from "job didn't run." |
| **orgSlug unbounded in dashboard** | Low | Dashboard queries accept any string for orgSlug; very long or malicious strings could be passed. Backend lookup fails safely but early validation is cleaner. |
| **Audit log list unbounded** | Medium | No public query lists audit logs with time bounds and pagination; UI or API could request unbounded data. |

### 9.2 Implemented (Industry-Standard)

1. **Logger** — Serialize with explicit `event` and `level` from payload then spread rest, so payload cannot overwrite `ts`, `event`, or `level`.
2. **Retention heartbeat** — Always log `retention.run` (including when `totalDeleted === 0`) so every run is visible for monitoring.
3. **orgSlug validation** — Dashboard queries validate `orgSlug` (non-empty, max 128 chars) and return null before hitting the DB when invalid.
4. **Audit list with bounds** — `auditLogs.listByOrg(orgSlug, sinceMs?, limit?)` with `AUDIT_VIEW`, max 90 days range, and page size capped at 50.
