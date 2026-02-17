# Dashboard Queries — Real-Time Analytics

Design for efficient Convex queries that power the analytics dashboard with **time filters** and **team (project / contributor) breakdowns**. All reads use indexes; no full table scans. Auth: org-scoped with `ANALYTICS_VIEW` permission.

---

## 1. Access Patterns

| Use case | Data | Time filter | Breakdown |
|----------|------|-------------|-----------|
| Org summary (last N days) | PRs, commits, deployments, cycle time | startDate..endDate | By project |
| Single project metrics | Same | startDate..endDate | — |
| DORA (deployment frequency, etc.) | projectDailyMetrics / deployments | Last 4 weeks | By project (optional) |
| Developer velocity | developerDailyMetrics | startDate..endDate | By contributorKey |
| Recent deployments list | deployments | — | By project (last N) |

---

## 2. Index Usage (No Full Scans)

- **projectDailyMetrics:** `by_project_date` (projectId, date) → for each project: `eq(projectId).gte("date", start).lte("date", end)`.
- **developerDailyMetrics:** `by_project_date` (projectId, date) → same range; or `by_project_contributor_date` for one contributor over time.
- **deployments:** `by_project_deployed` (projectId, deployedAt) → `eq(projectId).order("desc").take(n)`.

**Org scope:** Analytics tables are keyed by `projectId`. We resolve org → active project IDs (from `projects.by_org_active`), then query metrics per project. So “org dashboard” = 1 query for projects + N queries for metrics (N bounded, e.g. 50).

---

## 3. Time Filters

- **Format:** UTC date strings `YYYY-MM-DD`. Queries accept `startDate` and `endDate` (inclusive).
- **Validation:** Reject non-YYYY-MM-DD or inverted ranges. Cap range (e.g. max 366 days) to avoid unbounded reads.
- **Convex:** Index on `date` (string) supports `gte`/`lte`; no need for timestamp conversion in the query.

---

## 4. Auth and Multi-Tenancy

- Every dashboard query takes **org context** (e.g. `orgSlug`) and calls `requirePermission(ctx, orgId, Permission.ANALYTICS_VIEW)`.
- For project-scoped queries (e.g. one project’s metrics or deployments), resolve the project, then verify `project.orgId === orgId` and same permission.
- No cross-org data: project IDs are always derived from the org’s active projects or from a project that belongs to that org.

---

## 5. Query List (Implemented in `convex/dashboard.ts`)

| Query | Args | Purpose |
|-------|------|---------|
| `getProjectMetricsRange` | orgSlug, projectId, startDate, endDate | One project: daily metrics in [startDate, endDate]. Index: by_project_date. Returns daily rows + summary + avgPrCycleTimeMs. |
| `getOrgMetricsSummary` | orgSlug, startDate, endDate, projectIds? | Org: aggregate metrics over date range; optional projectIds filter. Returns summary + byProject breakdown. Max 50 projects. |
| `getDeveloperBreakdown` | orgSlug, projectId, startDate, endDate | One project: contributor totals (commits, PRs, reviews) in date range. Index: by_project_date. |
| `getOrgDeveloperBreakdown` | orgSlug, startDate, endDate, projectIds? | Org: contributor totals across selected projects. |
| `getRecentDeployments` | orgSlug, projectId, limit? | One project: last N deployments (default 20, max 100). Index: by_project_deployed desc. |
| `getOrgRecentDeployments` | orgSlug, limitPerProject?, projectIds? | Org: last N deployments per project across selected projects. |

---

## 6. Derived Metrics (Computed in Query)

Definitions and formulas are canonical in [METRICS_DEFINITIONS.md](./METRICS_DEFINITIONS.md). Summary:

- **Average PR cycle time:** `sum(totalPrCycleTimeMs) / sum(prsWithCycleTime)` (undefined if no merged PRs).
- **Merge rate:** `prsMerged / (prsMerged + prsClosed)` over the range (undefined if no closed PRs).
- **Deployment frequency (DORA):** Sum of `deployments` in range, or deployments per week (sum/4 for 4-week window); optionally “days with deployments” = count of days where `deployments > 0`.
- **Velocity:** Sum of commits, prsMerged, reviewsSubmitted over the range.

---

## 7. Bounds and Limits

- **Max date range:** 366 days (configurable) to keep index reads bounded.
- **Max projects per org summary:** 50 (so 1 + 50 index range reads per org summary).
- **Recent deployments:** Default 20, max 100 per project.

These limits keep query execution under Convex’s 1s and 4096 index reads where applicable.
