# Background Aggregation System — Precomputed Analytics

Design for a tiered, scheduled aggregation pipeline that precomputes analytics for fast dashboard reads, with clear boundaries, idempotency, and operational controls.

---

## 1. Goals

- **Performance:** Dashboards read pre-aggregated data (daily, optional rollups) instead of scanning raw events.
- **Predictable load:** Aggregation runs on a schedule with bounded work per run; no thundering herd.
- **Correctness:** Idempotent recompute; backfill and fix procedures without double-count.
- **Operability:** Retention, backfill, and optional health/cursor for monitoring.

---

## 2. Tiered Model

| Tier | Input | Output | Trigger | Purpose |
|------|--------|--------|---------|---------|
| **T1: Event → daily** | `repoEvents` | `projectDailyMetrics` (and optionally `developerDailyMetrics`) | Cron every 15 min | One row per (project, date); all dashboard ranges are sums over these rows. |
| **T2: Daily → rollups** (optional) | `projectDailyMetrics` | Snapshot/rollup tables | Cron (e.g. hourly) | One row per org/project per “window” (e.g. last_30_days) for fastest default view. |
| **Retention** | `repoEvents` | Deletes | Cron daily | Remove raw events older than N days to cap storage and cost. |

**Current implementation:** T1 and retention only. T2 is optional when “sum 30 daily rows per project” becomes a bottleneck (e.g. many orgs with many projects).

---

## 3. Tier 1: Event → Daily (Current)

### 3.1 Flow

1. **Cron** every 15 min: `api.analytics.runAggregation`.
2. **Action** fetches a batch of unaggregated events (`aggregatedAt === 0`), groups by `(projectId, date)`, and for each group calls internal mutation `aggregateProjectDay(projectId, date)`.
3. **Mutation** loads all events for that (projectId, date), recomputes daily counters, upserts `projectDailyMetrics`, marks events aggregated.

### 3.2 Caps and limits

- **Batch size:** 300 events per run (configurable).
- **Days per run:** Up to 25 distinct (projectId, date) per run to avoid action timeout.
- **Events per day per mutation:** Up to 15,000 (Convex document write limit); days with more are partially aggregated and retried on next run.

### 3.3 Idempotency

- Events with `aggregatedAt` set are never selected again.
- Recomputing a day overwrites the same `projectDailyMetrics` row; no double-count.

### 3.4 Optional: developerDailyMetrics

- Same `repoEvents` can be grouped by (projectId, date, **contributorKey**) and written to `developerDailyMetrics` (commits, prsOpened, prsMerged, reviewsSubmitted per contributor per day).
- **Options:** (A) Same job: in `aggregateProjectDay`, after writing `projectDailyMetrics`, compute per-contributor counts and upsert `developerDailyMetrics` for that (projectId, date). (B) Separate cron that runs after T1 and reads `projectDailyMetrics` or `repoEvents` to build developer metrics.
- **Recommendation:** (A) keeps one “recompute day” and avoids a second pass over events; add contributor extraction from payloads (push committer, PR user, review user) and upsert developerDailyMetrics in the same mutation (or a chained internal mutation) so both tables stay in sync.

---

## 4. Tier 2: Daily → Rollups (Optional)

When the default dashboard view (“last 30 days for this org”) is heavy (e.g. 50 projects × 30 days = 1,500 rows read and summed), add a rollup layer.

### 4.1 Schema (optional)

- **orgMetricsRollups:** `orgId`, `windowLabel` (e.g. `"last_30_days"`), `windowEndDate` (e.g. today), same metric fields as daily (prsOpened, prsMerged, commits, deployments, …), `updatedAt`.
- **Index:** `by_org_window` (orgId, windowLabel) for a single read per org per window.

### 4.2 Job

- **Trigger:** Cron hourly (or after T1 run).
- **Logic:** For each org (or only orgs with recent activity), compute last 30 days by summing `projectDailyMetrics` over (projectId, date) for projects in the org, then upsert `orgMetricsRollups` for (orgId, "last_30_days", today).
- **Dashboard:** If present, `getOrgMetricsSummary` can read `orgMetricsRollups` for (orgSlug, "last_30_days") when the requested range equals the last 30 days; otherwise fall back to summing daily rows.

### 4.3 When to add T2

- Add when dashboard latency or read capacity for “last 30 days” becomes an issue.
- Until then, summing daily rows in Convex is acceptable for tens of projects and 30 days.

---

## 5. Retention

### 5.1 repoEvents

- **Policy:** Keep raw events for a fixed window (e.g. **90 days**). Older rows are deleted to cap storage and comply with retention.
- **Job:** Cron daily (e.g. 02:00 UTC). Internal mutation that:
  - Computes cutoff timestamp (now - 90 days).
  - Queries `repoEvents` by `createdAt` (index `by_org_created` or a dedicated `by_created` if available) in batches (e.g. 500 docs per mutation), deletes docs with `createdAt < cutoff`.
  - Repeats until no more docs to delete (or cap iterations per run).
- **Idempotency:** Deleting already-deleted rows is a no-op. No need to touch `projectDailyMetrics`; daily metrics remain.

### 5.2 projectDailyMetrics / developerDailyMetrics

- Keep indefinitely; small and append-only by (project, date). Optional: much later, archive rows older than 2 years to cold storage if needed.

---

## 6. Scheduling Summary

| Job | Frequency | Purpose |
|-----|-----------|---------|
| **runAggregation** | Every 15 min | T1: repoEvents → projectDailyMetrics (and optionally developerDailyMetrics). |
| **retryFailedDeliveries** | Every 5 min | Webhook retries (existing). |
| **retentionRepoEvents** | Daily (e.g. 02:00 UTC) | Delete repoEvents older than 90 days. |
| **rollupOrgMetrics** (optional) | Hourly | T2: projectDailyMetrics → orgMetricsRollups for “last_30_days”. |

---

## 7. Backfill and Recompute

### 7.1 Recompute a single day

- Clear `aggregatedAt` for all `repoEvents` with (projectId, date) = (P, D) (set to 0).
- Run `runAggregation` (or call `aggregateProjectDay(P, D)` internally). Events are re-read, daily row overwritten.

### 7.2 Backfill a date range

- For each (projectId, date) in range: set `aggregatedAt = 0` on those events (batch mutations).
- Run `runAggregation` repeatedly until no unaggregated events remain for that range.

### 7.3 New project or repo linked later

- Events that were stored with `projectId` null remain in `repoEvents`. Once the repo is linked to a project, either:
  - **Option A:** Backfill: set `projectId` on those events (if you store orgId/integrationId/repo and can resolve projectId) and set `aggregatedAt = 0`, then run aggregation; or
  - **Option B:** Do not backfill; only new events (with projectId set at ingestion) are aggregated. Historical gap is acceptable for many use cases.

---

## 8. Observability

- **Logging:** Existing `[DevFlow] aggregation run` with processed/daysUpdated/cappedDays. Add similar log for retention (deleted count, cutoff).
- **Optional cursor table:** e.g. `aggregationCursor` with lastRunAt, lastProcessedEventId, pendingCountEstimate for dashboards and alerts. Not required for initial rollout.
- **Alerts:** On repeated runAggregation returning 0 while webhook volume is high (possible backlog); on retention job failing or taking too long.

---

## 9. Implementation Checklist

- [x] T1: repoEvents → projectDailyMetrics (cron 15 min).
- [ ] Optional: developerDailyMetrics in same T1 mutation.
- [x] Retention: cron job to delete repoEvents older than N days (`runRetention` action + `deleteOldRepoEventsBatch` internal mutation; cron every 24h, 90 days, max 20 batches of 500).
- [ ] Optional: T2 orgMetricsRollups + cron.
- [ ] Optional: aggregation cursor table and dashboard.

---

## 10. Summary

| Aspect | Choice |
|--------|--------|
| **T1** | Event → daily (projectDailyMetrics); cron 15 min; idempotent “recompute day”. |
| **T2** | Optional daily → rollups for “last 30 days” when read path needs optimization. |
| **Retention** | Daily job to delete repoEvents older than 90 days (batch delete). |
| **Backfill** | Reset `aggregatedAt` for range, re-run aggregation. |
| **Developer metrics** | Optional: same T1 job writes developerDailyMetrics from same events. |

This keeps a single, well-defined aggregation pipeline with optional tiers and retention for production-scale analytics.
