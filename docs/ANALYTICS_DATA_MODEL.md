# Analytics Data Model — PR Metrics, Deployments, Developer Activity

Design for storing and querying analytics in Convex: PR metrics, deployment frequency, DORA-style metrics, and developer activity. Aligned with multi-tenant SaaS, dashboard read patterns, and the existing webhook → aggregation pipeline.

---

## 1. Goals

- **PR metrics:** Open/merge/close counts, cycle time (open → merge), review volume; at project and (optionally) contributor level.
- **Deployments:** Frequency (DORA), “last N deployments” list, and optional lead time (merge → deploy).
- **Developer activity:** Velocity and contribution breakdown (commits, PRs, reviews) per contributor per project/day.
- **Scale:** Pre-aggregate where possible; avoid scanning raw events at read time. Support thousands of projects and millions of events with bounded query cost.

---

## 2. Table Overview

| Table | Purpose |
|-------|--------|
| `repoEvents` | Raw webhook events (push, pull_request, pull_request_review, etc.). Source for all aggregations. |
| `projectDailyMetrics` | One row per (project, date): PR counts, commits, deployments, cycle time sums, reviews. **Primary table for project-level dashboards.** |
| `deployments` | One row per deployment event (project, time, ref, commit). Enables “recent deployments” and lead-time calculations. |
| `developerDailyMetrics` | One row per (project, date, contributor): commits, PRs, reviews. Enables velocity and “who did what” by contributor. |

**Derived (no extra tables):** DORA deployment frequency, average PR cycle time, and merge rate are defined and calculated as in [METRICS_DEFINITIONS.md](./METRICS_DEFINITIONS.md) from `projectDailyMetrics` (and optionally `deployments`).

---

## 3. Current Tables (Existing)

### 3.1 `repoEvents`

- **Role:** Ingestion buffer and source of truth for event-level data. Written by webhook processing; read by aggregation jobs (and optionally by “raw activity” or debugging).
- **Key fields:** `orgId`, `integrationId`, `projectId` (optional until repo is linked), `eventType`, `payload` (JSON string), `createdAt`, `aggregatedAt` (0 = unaggregated, non-zero = aggregated).
- **Indexes:** `by_project_created`, `by_org_created`, `by_aggregated_created` (for aggregation job). See ANALYTICS_AGGREGATION.md for aggregation flow.
- **Retention:** Recommend 90 days (or similar); archive/delete older rows to control size. Daily metrics and deployment/developer tables retain the analytics value.

### 3.2 `projectDailyMetrics`

- **Role:** Pre-aggregated project-level metrics per calendar day. **Primary read path** for dashboards: “last 30 days velocity,” “PR cycle time,” “deployment frequency.”
- **Granularity:** One row per `(projectId, date)` where `date` is UTC `YYYY-MM-DD`.
- **Fields:**

| Field | Type | Meaning |
|-------|------|--------|
| `projectId` | `id("projects")` | Project (repo). |
| `date` | `string` | UTC date. |
| `prsOpened` | number | PRs opened that day. |
| `prsMerged` | number | PRs merged that day. |
| `prsClosed` | number | PRs closed without merge. |
| `commits` | number | Commit count (from push events). |
| `deployments` | number | Deployment count (e.g. push to default branch or deployment event). |
| `totalPrCycleTimeMs` | number | Sum of (merged_at − created_at) in ms for merged PRs. |
| `prsWithCycleTime` | number | Count of merged PRs with cycle time. |
| `reviewsSubmitted` | number | Reviews submitted that day. |
| `updatedAt` | number | Last aggregation run for this row. |

- **Index:** `by_project_date` → “metrics for project P in date range [D1, D2]” (e.g. last 30 days).
- **Idempotency:** Aggregation job recomputes each day from `repoEvents` and overwrites this row; no double-count.

**Query examples:**

- “PR metrics last 30 days”: `projectDailyMetrics` with `projectId` + `date >= (today - 30)`.
- “Deployment frequency (DORA)”: Sum `deployments` (or count days with `deployments > 0`) over last 4 weeks.
- “Average PR cycle time (last 14 days)”: `sum(totalPrCycleTimeMs) / sum(prsWithCycleTime)` over that range.

---

## 4. New Tables (Recommended)

### 4.1 `deployments`

- **Role:** One record per deployment event. Used for “last N deployments” lists and for computing lead time (time from merge to deploy) when combined with PR merge times.
- **When to write:** From webhook processing or aggregation: when a push to default branch, `workflow_run` success, or `deployment_status` success is observed. Write once per deployment event (idempotent by project + ref + commitSha + deployedAt or by external deployment id if available).
- **Fields:**

| Field | Type | Meaning |
|-------|------|--------|
| `projectId` | `id("projects")` | Project. |
| `deployedAt` | number | Timestamp (ms) of deployment. |
| `ref` | string | Branch/tag ref (e.g. `refs/heads/main`). |
| `commitSha` | optional string | Commit SHA if known. |
| `source` | literal | How we inferred: `"push"` \| `"workflow_run"` \| `"deployment_status"`. |

- **Index:** `by_project_deployed` on `(projectId, deployedAt)` descending → “last N deployments for project P.”
- **Retention:** Keep last 90–180 days; delete or archive older rows to bound size.

**Query examples:**

- “Last 10 deployments”: `deployments` with `by_project_deployed`, `projectId`, order desc, take 10.
- “Deployment frequency”: Count rows in last 4 weeks (or use `projectDailyMetrics.deployments` sum).

### 4.2 `developerDailyMetrics`

- **Role:** Per-contributor, per-project, per-day counts. Enables “developer velocity” and “who did what” without scanning raw payloads.
- **Contributor identity:** Use a **contributor key** string (e.g. `github:${login}` or `gitlab:${username}`) so we don’t require a separate `contributors` table at first. Optional: add a `contributors` table later for display names and linking to Convex `users` (e.g. when SSO maps GitHub login to a user).
- **When to write:** Same aggregation pipeline that writes `projectDailyMetrics`: when processing `repoEvents` for a (projectId, date), also compute per-`contributorKey` counts from payloads (push committer, PR author, review submitter) and upsert `developerDailyMetrics`.
- **Fields:**

| Field | Type | Meaning |
|-------|------|--------|
| `projectId` | `id("projects")` | Project. |
| `date` | string | UTC date `YYYY-MM-DD`. |
| `contributorKey` | string | Stable identity, e.g. `github:octocat`. |
| `commits` | number | Commits attributed to this contributor that day. |
| `prsOpened` | number | PRs opened. |
| `prsMerged` | number | PRs merged. |
| `reviewsSubmitted` | number | Reviews submitted. |
| `updatedAt` | number | Last aggregation run. |

- **Indexes:**
  - `by_project_date` → “all contributors for project P on date D” (e.g. sprint day).
  - `by_project_contributor_date` → “contributor C’s activity in project P over date range” (velocity over time).
- **Idempotency:** Same “recompute day” approach: for each (projectId, date) load all events, recompute per-contributor counts, replace all rows for that (projectId, date) (e.g. delete existing for that day then insert, or upsert by (projectId, date, contributorKey)).

**Query examples:**

- “Velocity by contributor (last 14 days)”: `developerDailyMetrics` with `by_project_contributor_date`, sum commits/PRs/reviews per contributor.
- “Sprint progress by person”: Filter by project + sprint date range, group by contributorKey.

---

## 5. Access Patterns Summary

| Use case | Primary table(s) | Index / query |
|----------|------------------|----------------|
| PR metrics (open/merge/close, cycle time) | `projectDailyMetrics` | `by_project_date`, date range |
| Deployment frequency (DORA) | `projectDailyMetrics` or `deployments` | Sum/count over last 4 weeks |
| Last N deployments | `deployments` | `by_project_deployed` desc |
| Lead time for changes | `deployments` + PR merge times from events or derived | Join or compute in application |
| Developer velocity (per project) | `developerDailyMetrics` | `by_project_contributor_date` or `by_project_date` |
| Sprint progress | `projectDailyMetrics` (+ optional `developerDailyMetrics`) | By project + sprint date range |

---

## 6. Design Decisions and Tradeoffs

### 6.1 Pre-aggregation vs. raw events at read time

- **Decision:** Store daily (and developer-daily) aggregates; keep raw events for a limited retention and for backfill/recompute.
- **Tradeoff:** Dashboards stay fast and scalable; aggregation jobs absorb the cost. Slight delay (e.g. 15 min) for new data; acceptable for “near real-time” product goals.

### 6.2 Contributor = string key (no `contributors` table initially)

- **Decision:** Use `contributorKey` (e.g. `github:login`) in `developerDailyMetrics` so we can ship velocity and “who did what” without maintaining a separate contributor dimension.
- **Tradeoff:** Display names require reading from provider (e.g. GitHub API) or a small cache table later. Adding a `contributors(orgId, provider, externalId, displayName)` table later is backward-compatible.

### 6.3 Deployment records separate from daily count

- **Decision:** Keep `projectDailyMetrics.deployments` for frequency and DORA; add `deployments` table for “last N” and lead time.
- **Tradeoff:** Two sources of deployment data; ensure aggregation writes both (count into daily, row into `deployments`) so they stay consistent.

### 6.4 Code quality metrics

- **Future:** Code quality (e.g. from Sonar, CodeClimate, or PR check results) can be added as `projectQualitySnapshots(projectId, date, source, score, details)` or similar when integrating those systems. Not required for the initial analytics data model.

---

## 7. Security and Multi-Tenancy

- **Org scope:** All analytics tables are reachable only via `projectId` (and projects are org-scoped). Enforce in Convex: resolve project, then check org membership and RBAC before returning `projectDailyMetrics`, `deployments`, or `developerDailyMetrics`. Do not expose cross-org data.
- **RBAC:** Use existing org/project permissions; “viewer” can read analytics; “member” and above as today. No PII in metrics tables; contributor keys are provider identities, not Convex user IDs (link to users only if you add a contributors table and mapping).

---

## 8. Summary

| Area | Storage | Notes |
|------|---------|--------|
| **PR metrics** | `projectDailyMetrics` | Counts and cycle time sums; derive averages in queries. |
| **Deployments** | `projectDailyMetrics.deployments` + `deployments` table | Count for frequency; rows for “last N” and lead time. |
| **Developer activity** | `developerDailyMetrics` | Per (project, date, contributorKey); supports velocity and sprint breakdown. |
| **DORA** | Derived from above | Deployment frequency, lead time (and later change failure rate / MTTR with incident data). |

This design keeps the Convex analytics model consistent with the existing pipeline (repoEvents → projectDailyMetrics), adds deployment records and developer-day metrics for the requested use cases, and stays ready for code quality and contributor display-name tables later.
