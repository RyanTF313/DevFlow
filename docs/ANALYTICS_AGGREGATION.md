# Webhook Events → Analytics: Transformation and Aggregation

Design for processing ingested webhook events (`repoEvents`) and transforming them into analytics data: event taxonomy, aggregation strategy, storage, and DORA/velocity semantics.

---

## 1. Goals

- **Input:** Raw events in `repoEvents` (GitHub push, pull_request, pull_request_review, etc.) with JSON payload and `createdAt`.
- **Output:** Pre-aggregated tables that support dashboards (sprint progress, velocity, PR analytics, deployment frequency, DORA) without scanning raw events at read time.
- **Properties:** Idempotent (re-running aggregation does not double-count), batch-oriented (scalable), and backfill-friendly (recompute a day or range).

---

## 2. Event Taxonomy and Metrics Mapping

### 2.1 GitHub event types → analytics concepts

| GitHub event       | Action / condition              | Metrics affected |
|--------------------|--------------------------------|------------------|
| `push`             | —                              | `commits` (+ number of commits in payload); if ref is default branch or release tag → `deployments` (+1). |
| `pull_request`     | `opened`                       | `prsOpened` +1. |
| `pull_request`     | `closed` + `merged == true`    | `prsMerged` +1; PR cycle time = `merged_at - created_at` → `totalPrCycleTimeMs` += ms, `prsWithCycleTime` +1. |
| `pull_request`     | `closed` + `merged == false`   | `prsClosed` +1. |
| `pull_request_review` | `submitted`                  | `reviewsSubmitted` +1. |

Optional (when supported): `workflow_run` (e.g. success on main) → `deployments` +1; `deployment_status` → deployment events.

### 2.2 Event time vs. bucket date

- **Bucket:** All metrics are stored per **(projectId, date)** where `date` is UTC date string `YYYY-MM-DD`.
- **Source of time:** Use the event’s **payload** timestamp when available (e.g. `pull_request.merged_at`, `push.repository.updated_at` or event `createdAt`). Fallback: `repoEvents.createdAt` (ingestion time). This keeps metrics aligned to when the work happened, not when the webhook was received.

### 2.3 Project and org scope

- Events with `projectId` are aggregated into `projectDailyMetrics` by `(projectId, date)`.
- Events without `projectId` (repo not yet linked as a project) are skipped for project-level metrics; they remain in `repoEvents` for future backfill when the repo is added as a project.

---

## 3. Aggregation Strategy

### 3.1 Batch “recompute day” (recommended)

- **Trigger:** Scheduled job (e.g. every 15 minutes) runs an aggregation action.
- **Input:** Events with `aggregatedAt == null` (not yet aggregated), ordered by `createdAt`, in batches (e.g. 200–500).
- **Logic:**
  1. Take a batch of unaggregated events.
  2. Group by `(projectId, date)` (date from payload or `createdAt`; only events with non-null `projectId`).
  3. For each `(projectId, date)` that appears in the batch:
     - Load **all** `repoEvents` for that project and that calendar day (idempotent “recompute day”).
     - Parse payloads and compute **full** daily counters (prsOpened, prsMerged, commits, deployments, totalPrCycleTimeMs, etc.).
     - Upsert `projectDailyMetrics` for that `(projectId, date)` (one row per project per day).
     - Set `aggregatedAt = now()` on **all** events for that (projectId, date).
  4. Repeat until no unaggregated events remain (or limit per run to bound latency).

- **Idempotency:** Each event is counted only in the day it belongs to; once `aggregatedAt` is set, it is not processed again. Re-running the job only processes new events; recomputing a full day overwrites the same `projectDailyMetrics` row, so no double-count.

### 3.2 Why batch instead of event-by-event

- **Throughput:** One mutation per event would create a write storm at scale. Batching reduces writes and keeps dashboard reads cheap (read pre-aggregated rows).
- **Correctness:** “Recompute day” avoids drift from incremental bugs and makes backfills and fixes simple (clear `aggregatedAt` for a range and re-run).
- **Tradeoff:** Dashboards see new data after the aggregation run (e.g. up to 15 minutes delay). For “real-time” feel, run the job every 5–10 minutes or add a lightweight event-driven bump for “today” only.

---

## 4. Storage Strategy

### 4.1 Tables

- **`repoEvents`** (existing): Raw events; **`aggregatedAt`** (optional number): `0` = not yet aggregated (enables index queries); non-zero = timestamp when aggregated. Indexes: `by_project_created`, `by_org_created`, **`by_aggregated_created`** `(aggregatedAt, createdAt)` for the aggregation job. New inserts set `aggregatedAt: 0`; after aggregation we set `aggregatedAt = Date.now()`.
- **Backfill:** Existing rows with `aggregatedAt` undefined are not in the index; run a one-off migration to set `aggregatedAt: 0` on those rows if you need to aggregate historical events.
- **`projectDailyMetrics`**: One row per (projectId, date). Fields: `prsOpened`, `prsMerged`, `prsClosed`, `commits`, `deployments`, `totalPrCycleTimeMs`, `prsWithCycleTime`, `reviewsSubmitted`, `updatedAt`. Index: `by_project_date` for “last N days” and “date range” queries.

### 4.2 Derived metrics (no extra tables)

- **PR cycle time (average):** `totalPrCycleTimeMs / prsWithCycleTime` from `projectDailyMetrics`.
- **Deployment frequency (DORA):** Count of days with `deployments > 0` in the last 4 weeks (or sum of `deployments`).
- **Lead time for changes:** From PR merged to deploy (requires deployment attribution; can approximate with “time from merge to next deploy” or use `merged_at` and deployment events).
- **Change failure rate:** Failures / total deployments (needs failure events or CI data; can add later).
- **MTTR:** Mean time to restore (needs incident/recovery data; can add later).

These can be computed in Convex queries from `projectDailyMetrics` (and optionally `repoEvents`) so we don’t store duplicate DORA rows unless we want a materialized DORA cache table for heavy dashboards.

### 4.3 Retention

- **`repoEvents`:** Keep for a fixed period (e.g. 90 days) for backfill and audit; then delete or archive. Run a scheduled job that deletes rows with `createdAt` older than the retention window.
- **`projectDailyMetrics`:** Keep indefinitely; small and append-only by (project, date) with overwrite on recompute.

---

## 5. Processing Pipeline (Convex)

### 5.1 Flow

1. **Cron** (e.g. every 15 min): runs action `analytics.aggregateRepoEvents`.
2. **Action** `aggregateRepoEvents`:
   - Calls internal query to get a batch of events where `aggregatedAt` is null (e.g. by `createdAt` asc, limit 300). If none, return.
   - Groups by `(projectId, date)` (skip events without `projectId`).
   - For each (projectId, date): calls internal mutation `aggregateProjectDay(projectId, date)`.
   - Mutation: loads all events for that (projectId, date), parses payloads, computes counters, upserts `projectDailyMetrics`, sets `aggregatedAt` on those events.
3. **Idempotency:** Events with `aggregatedAt` set are never selected again; recomputing the same day overwrites the same daily row.

### 5.2 Event parsing (GitHub payloads)

- **push:** `payload.commits.length` (or 1 if no commits array); `payload.ref` and `repository.default_branch` or tags for deployment.
- **pull_request:** `action`, `pull_request.merged`, `pull_request.merged_at`, `pull_request.created_at`; cycle time = `new Date(merged_at) - new Date(created_at)` in ms.
- **pull_request_review:** `action === 'submitted'` → one review.

Deployment heuristic: push to `refs/heads/main` (or default branch) or push with tag matching a release pattern; or use `workflow_run` / `deployment_status` when available.

---

## 6. Query Patterns for Dashboards

- **“Last 30 days velocity” (per project):** Query `projectDailyMetrics` with `projectId` and `date >= (today - 30)`; sum or average as needed.
- **“DORA deployment frequency”:** Sum `deployments` over last 4 weeks (or count days with deployments > 0).
- **“PR cycle time (last 14 days)”:** Sum `totalPrCycleTimeMs` / sum `prsWithCycleTime` for that range.
- **“Sprint progress”:** Use `projectDailyMetrics` for the sprint date range; combine with “sprint” definition (e.g. from a separate sprint table or date window).

---

## 7. Summary

| Aspect        | Choice |
|---------------|--------|
| **Granularity** | One row per (projectId, date). |
| **Trigger**     | Scheduled batch job (e.g. every 15 min). |
| **Idempotency** | `aggregatedAt` on `repoEvents`; “recompute day” overwrites one daily row. |
| **Event → metrics** | Parse GitHub payloads; map push/PR/review to counters and cycle time. |
| **DORA / velocity** | Derived from `projectDailyMetrics` in queries (or optional cache table). |
| **Retention**   | Raw events: e.g. 90 days; daily metrics: keep. |

This keeps ingestion (webhook → `repoEvents`) separate from analytics (events → `projectDailyMetrics`) and gives a clear, backfill-friendly aggregation and storage strategy.
