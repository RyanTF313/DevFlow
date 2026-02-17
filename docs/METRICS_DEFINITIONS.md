# Key Engineering Metrics — Definitions and Calculation

Canonical definitions for PR cycle time, merge rate, deployment frequency, and related metrics. Used by dashboards, product copy, and DORA reporting. All formulas align with `projectDailyMetrics` and dashboard queries.

---

## 1. PR Cycle Time

### Definition

**PR cycle time** is the time from when a pull request is **opened** until it is **merged** (into the target branch).

- **Per PR:** `cycle_time = merged_at - created_at` (GitHub `pull_request.created_at` and `pull_request.merged_at`).
- **Unit:** Milliseconds (stored); displayed typically in hours or days.

### How we compute it

- **Event source:** GitHub `pull_request` with `action: "closed"` and `pull_request.merged === true`.
- **Formula:** `cycle_time_ms = new Date(merged_at).getTime() - new Date(created_at).getTime()`.
- **Storage:** For each merged PR we add:
  - `totalPrCycleTimeMs` += cycle_time_ms
  - `prsWithCycleTime` += 1  
  (in `projectDailyMetrics` per project per day).

### Aggregation over a time window

- **Average PR cycle time (over a date range):**
  - `sum(totalPrCycleTimeMs) / sum(prsWithCycleTime)` for all days in the range.
  - If `prsWithCycleTime === 0`, the metric is **undefined** (show “—” or “No data”).
- **Median / percentiles:** Not stored pre-aggregated; would require storing per-PR cycle times or computing from raw events in a separate pipeline.

### Tradeoffs

- **In scope:** Open → merge only. Does not include “first commit to open” or “first review to merge.”
- **Clock:** Uses GitHub’s timestamps (UTC). Weekend vs weekday is not distinguished in the base metric.
- **Outliers:** Very long-lived PRs (e.g. 90 days) are included; consider P95 or “excluding PRs > N days” for reporting if needed later.

---

## 2. Merge Rate

### Definition

**Merge rate** is the fraction of **closed** pull requests (in a given period) that were **merged** (vs closed without merge).

- **Formula (recommended):**  
  `merge_rate = prsMerged / (prsMerged + prsClosed)`  
  over the selected date range.
- **Denominator:** All PRs that closed in the period (merged + closed-without-merge).
- **Range:** 0–1 (or 0–100% when expressed as percentage).

### How we compute it

- **Event source:** GitHub `pull_request` with `action: "closed"`. We count:
  - `prsMerged`: `merged === true`
  - `prsClosed`: `merged === false`
- **Storage:** `projectDailyMetrics.prsMerged` and `projectDailyMetrics.prsClosed` per project per day.
- **Over a window:**  
  `mergeRate = sum(prsMerged) / (sum(prsMerged) + sum(prsClosed))`.  
  If denominator is 0, the metric is **undefined**.

### Alternative definition (not used by default)

- **“Merge rate of opened”:** PRs opened in the period that were eventually merged. Would require matching opens to closes across days (or a different event model); we do not compute this by default.

### Tradeoffs

- **Period semantics:** “Closed in period” is easy to explain and matches our daily counters. “Opened in period and later merged” would be more nuanced and require cross-day logic.
- **Draft PRs:** If a PR is closed as “closed without merge,” it counts as `prsClosed`; draft PRs closed without merge are included.

---

## 3. Deployment Frequency (DORA)

### Definition (DORA)

**Deployment frequency** is how often the team deploys to production (or to a chosen environment). DORA typically measures this over a rolling window (e.g. **last 4 weeks**).

### How we compute it

**Option A — Count of deployments (recommended for “how many”):**

- `deployment_count = sum(projectDailyMetrics.deployments)` over the last 4 weeks (or chosen window).
- **Unit:** Number of deployments in the window (e.g. “12 deployments in last 4 weeks”).

**Option B — Deployments per week (for DORA “elite” bands):**

- `deployments_per_week = deployment_count / 4` (for a 4-week window).
- Often used to map to DORA categories (e.g. elite: multiple per day; high: weekly; etc.).

**Option C — Days with at least one deployment:**

- `days_with_deployments = count(days in range where projectDailyMetrics.deployments > 0)`.
- Useful for “how many days we shipped” (e.g. “shipped on 8 of last 20 days”).

### What counts as a deployment

- **Currently:** A push to the repository’s **default branch** (e.g. `main` / `master`) is counted as one deployment (in `projectDailyMetrics.deployments` and optionally in the `deployments` table).
- **Optional (when implemented):** `workflow_run` success or `deployment_status` success can also increment deployment count.
- **Scope:** Per project (repo). Org-level deployment frequency = sum over selected projects.

### Dashboard usage

- Use **Option A** for a single “Deployment count (last 4 weeks)” or “Deployments” trend.
- Use **Option B** when showing DORA “Deployment frequency” category (e.g. “X per week”).
- Use **Option C** for “Deployment days” or “Ship days” if the product wants that view.

---

## 4. Other Metrics (Brief)

| Metric | Definition | Source in our system |
|--------|------------|----------------------|
| **PRs opened** | Count of PRs opened in the period | `sum(projectDailyMetrics.prsOpened)` |
| **PRs merged** | Count of PRs merged in the period | `sum(projectDailyMetrics.prsMerged)` |
| **PRs closed (no merge)** | Count of PRs closed without merge | `sum(projectDailyMetrics.prsClosed)` |
| **Commits** | Count of commits (from push events) | `sum(projectDailyMetrics.commits)` |
| **Reviews submitted** | Count of PR reviews submitted | `sum(projectDailyMetrics.reviewsSubmitted)` |
| **Average cycle time (display)** | Same as §1; show in hours or days | `avgPrCycleTimeMs` → e.g. `(ms / 3600000).toFixed(1) + ' h'` |

---

## 5. Summary Table (Implementation Reference)

| Metric | Formula (over date range) | Stored fields | Edge case |
|--------|----------------------------|---------------|-----------|
| **PR cycle time (avg)** | `sum(totalPrCycleTimeMs) / sum(prsWithCycleTime)` | totalPrCycleTimeMs, prsWithCycleTime | No merged PRs → undefined |
| **Merge rate** | `prsMerged / (prsMerged + prsClosed)` | prsMerged, prsClosed | No closed PRs → undefined |
| **Deployment frequency** | `sum(deployments)` or `sum(deployments)/4` (per week) | deployments | — |
| **Deployment days** | Count of days with `deployments > 0` | deployments | — |

All sums are over the selected `[startDate, endDate]` and, for org views, over the selected projects. Dashboard queries in `convex/dashboard.ts` implement these from `projectDailyMetrics` (and optionally `deployments` for “last N” lists).
