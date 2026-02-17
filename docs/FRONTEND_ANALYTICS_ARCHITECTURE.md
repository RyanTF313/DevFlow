# Frontend Architecture: Analytics Dashboard

Design for the analytics dashboard UI: component hierarchy, state management, data fetching, and how they align with Convex dashboard queries and RBAC.

---

## 1. Goals

- **Real-time:** Data updates when aggregation runs (Convex subscriptions).
- **Shareable:** Date range and project filter in URL so links and bookmarks preserve context.
- **Scalable:** Clear separation so new metrics or views can be added without refactors.
- **Accessible:** Loading and empty states; no flash of wrong-org data (org from URL + Convex auth).

---

## 2. Principles

| Principle | Application |
|-----------|-------------|
| **Convex as source of truth** | All analytics data comes from `useQuery(api.dashboard.*)`. No client-side cache layer (no React Query/SWR) for this data. |
| **Minimal client state** | Only UI state: date range, selected project filter, active tab. No duplicate “server state” in Redux/Zustand. |
| **URL for shareable state** | `?from=YYYY-MM-DD&to=YYYY-MM-DD&projects=id1,id2` so sharing the analytics link preserves filters. |
| **Colocation of data and view** | Components that need data call `useQuery` with `orgSlug` from `useOrgSlug()`. Pages compose components and provide filter context (date range, project IDs) via props or a small context. |
| **Permission at the API** | `ANALYTICS_VIEW` is enforced in Convex; the analytics page assumes that if the user can render the org shell, they can hit dashboard queries (getBySlug already gates org access). |

---

## 3. Route and Layout

- **Route:** `/dashboard/[orgSlug]/analytics` (existing).
- **Layout:** Single analytics page that includes:
  - **Filters bar:** Date range picker (from/to), optional multi-select for projects (“All projects” or a subset). Filters drive URL search params and all child queries.
  - **Content area:** Tabs or sections: **Overview** | **By project** | **By developer** | **Deployments** (or a single scrollable page with sections).

**Design choice:** One page with sections/tabs keeps one URL and one set of filters. Alternative: `/analytics/projects`, `/analytics/developers` with shared layout and shared query params—both are valid; this doc assumes one page with sections.

---

## 4. Component Hierarchy

```
AnalyticsPage (page.tsx)
├── AnalyticsFilters (date range, project filter; writes URL)
├── AnalyticsContent (reads URL / filter context, renders section)
│   ├── OverviewSection
│   │   ├── SummaryCards (PR cycle time, merge rate, deployments, velocity)
│   │   └── Optional: small chart or table (e.g. daily trend)
│   ├── ByProjectSection
│   │   └── ProjectMetricsTable (rows = projects, columns = metrics)
│   ├── ByDeveloperSection
│   │   └── DeveloperMetricsTable (rows = contributorKey, columns = commits, PRs, reviews)
│   └── DeploymentsSection
│       └── RecentDeploymentsList (by project, last N)
```

**Drill-down (optional):** Clicking a project could open a detail view (e.g. `/dashboard/[orgSlug]/analytics?project=projectId`) or a modal that shows `getProjectMetricsRange`, `getDeveloperBreakdown`, and `getRecentDeployments` for that project. Same filters (date range) apply.

---

## 5. State Management

### 5.1 Server state (Convex)

- **Queries used:** `getOrgMetricsSummary`, `getOrgDeveloperBreakdown`, `getOrgRecentDeployments` for org-wide views; `getProjectMetricsRange`, `getDeveloperBreakdown`, `getRecentDeployments` for project drill-down.
- **No global cache:** Each component that needs data calls `useQuery` with the same args (orgSlug, startDate, endDate, projectIds). Convex deduplicates subscriptions; multiple components with the same args = one subscription.
- **Loading:** `useQuery` returns `undefined` while loading. Components show skeletons or spinners.
- **Empty / error:** Query returns `null` when no data or not allowed. Show empty state or “No data for this range.”

### 5.2 Local UI state

| State | Where it lives | Default | Sync to URL |
|-------|----------------|--------|-------------|
| Date range (start, end) | URL search params `from`, `to` | Last 30 days | Yes |
| Project filter (ids) | URL search param `projects` (comma-separated ids) | All projects | Yes |
| Active section/tab | Local React state (or URL `section=overview`) | Overview | Optional |

**Reading filters:** A small hook `useAnalyticsFilters()` reads `useSearchParams()`, parses `from`/`to`/`projects`, validates (e.g. max 366 days), and returns `{ startDate, endDate, projectIds }`. Default to last 30 days when params missing or invalid. In Next.js App Router, components that use `useSearchParams()` should be wrapped in `<Suspense>` so the rest of the page can render while the client hydrates (or use a static fallback for the filters bar).

**Writing filters:** `AnalyticsFilters` updates the URL via `router.push` or `router.replace` with new search params so Convex queries (which take startDate, endDate, projectIds) re-run with the new args.

---

## 6. Data Fetching Patterns

### 6.1 Who fetches

- **Overview:** A single component (e.g. `OverviewSection`) calls `useQuery(api.dashboard.getOrgMetricsSummary, { orgSlug, startDate, endDate, projectIds })`. It receives filter values from the page (passed as props or from a context that reads URL).
- **By project:** Same query as overview; we already have `byProject` in the response. So either Overview and ByProject share one query (page fetches once and passes data) or each section calls `getOrgMetricsSummary` with the same args (Convex dedupes). **Recommendation:** Each section calls the query it needs. Simpler and avoids prop drilling; Convex handles deduplication.
- **By developer:** `useQuery(api.dashboard.getOrgDeveloperBreakdown, { orgSlug, startDate, endDate, projectIds })`.
- **Deployments:** `useQuery(api.dashboard.getOrgRecentDeployments, { orgSlug, limitPerProject, projectIds })`.

**Org slug:** Every component that fetches gets `orgSlug` from `useOrgSlug()` so the page doesn’t need to pass it down.

### 6.2 Filter flow

1. Page (or layout) reads URL via `useAnalyticsFilters()` and gets `{ startDate, endDate, projectIds }`.
2. Page passes these to each section as props, or wraps content in an `AnalyticsFiltersContext` that provides them.
3. Each section uses `useOrgSlug()` + filter values and calls the appropriate `useQuery`.
4. When the user changes date range or projects in `AnalyticsFilters`, update URL; React re-renders, hook returns new filter values, queries re-run with new args.

### 6.3 Loading and empty states

- **Loading:** While `data === undefined`, show section skeletons (e.g. card placeholders, table with N skeleton rows).
- **No data:** When `data === null` or summary object is empty, show “No data for this range” or “Connect repos and wait for data.”
- **Error:** If a query throws (e.g. network), Convex/react can surface it; use a small error boundary for the analytics content or show an inline message.

---

## 7. File and Folder Structure

```
app/(dashboard)/dashboard/[orgSlug]/analytics/
  page.tsx                    # Client page: filters + content sections

components/features/analytics/
  AnalyticsFilters.tsx        # Date range + project multi-select; syncs to URL
  AnalyticsContent.tsx        # Tabs/sections wrapper; renders Overview, ByProject, ByDeveloper, Deployments
  OverviewSection.tsx         # Summary cards + optional chart
  ProjectMetricsTable.tsx     # Per-project metrics from getOrgMetricsSummary.byProject
  DeveloperMetricsTable.tsx   # Per-contributor from getOrgDeveloperBreakdown
  RecentDeploymentsList.tsx   # From getOrgRecentDeployments
  SummaryCard.tsx             # Reusable metric card (label, value, subtext)

hooks/
  use-org-slug.ts             # Existing
  use-analytics-filters.ts    # Parse from/to/projects from URL; return startDate, endDate, projectIds; default last 30 days
```

**Shared UI:** Use existing or add: `Card`, `Skeleton`, `Table`, `Select`/`Dropdown` for project filter. Prefer design system components so analytics stays consistent with the rest of the app.

---

## 8. Metrics Display (alignment with METRICS_DEFINITIONS)

- **PR cycle time:** Show `summary.avgPrCycleTimeMs` as hours or days (e.g. `(ms / 3600000).toFixed(1) + ' h'`). If `null`, show “—”.
- **Merge rate:** Show `summary.mergeRate` as percentage; if `null`, show “—”.
- **Deployment frequency:** Show `summary.deployments` (count in range) or “X per week” (e.g. count/4 for 4 weeks). See METRICS_DEFINITIONS.md.
- **Velocity:** Commits, PRs merged, reviews submitted from `summary`; same for by-project and by-developer tables.

---

## 9. Summary Table

| Concern | Approach |
|---------|----------|
| **Data source** | Convex `api.dashboard.*` only; real-time via subscriptions. |
| **Client state** | Date range + project filter (+ optional tab); stored in URL. |
| **Who fetches** | Each section component calls `useQuery` with orgSlug + filters. |
| **Filters** | `useAnalyticsFilters()` reads URL; `AnalyticsFilters` writes URL. |
| **Loading** | Per-query: show skeleton when data === undefined. |
| **Empty** | When data === null or empty, show “No data” message. |
| **Permissions** | Enforced in Convex; analytics page only rendered after org shell (getBySlug) so user has access. |

This keeps the frontend simple, shareable, and aligned with the existing Convex dashboard queries and metrics definitions.
