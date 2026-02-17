# Logging and Monitoring Strategy

Design for production observability: structured logging, what to monitor, and how to detect webhook failures and performance issues.

---

## 1. Goals

- **Operational visibility:** Know when webhooks fail, when aggregation is behind, and when retention or other jobs fail.
- **Structured logs:** Machine-parseable (e.g. JSON) so log streamers and SIEMs can filter and alert.
- **No PII in logs:** Avoid logging user names, emails, or tokens; use IDs and sanitized messages only.
- **Convex constraints:** Respect Convex limits (e.g. 4 KiB per console.log line); logs are ephemeral unless streamed elsewhere.

---

## 2. Logging Principles

| Principle | Application |
|-----------|-------------|
| **Structured** | Emit one JSON object per log line: `event`, `level`, `message`, and optional `payload` (flat key-value). |
| **Levels** | Use `info`, `warn`, `error`. Reserve `error` for failures that need alerting. |
| **Event types** | Use a fixed set of event names (e.g. `webhook.processed`, `webhook.failed`, `aggregation.run`, `retention.run`) so consumers can filter. |
| **No PII** | Log `deliveryId`, `orgId`, `projectId`, counts, and sanitized error messages—not emails, names, or payload bodies. |
| **Single line** | Keep each log to one line (JSON) so line-based streamers work. Convex limits each line to 4 KiB. |

---

## 3. What to Log

### 3.1 Webhook pipeline

| Event | When | Level | Payload (example) |
|-------|------|--------|--------------------|
| **webhook.delivery.accepted** | HTTP handler accepted a delivery (inserted, processing scheduled). | info | `deliveryId`, `eventType`, `installationId` (for rate/cardinality). |
| **webhook.delivery.rejected** | HTTP handler rejected (missing headers, body too large, invalid JSON). | warn | `reason` (e.g. "missing x-github-delivery"), no deliveryId. |
| **webhook.process.failed** | processDelivery marked delivery as failed (signature, integration, insert error). | error | `deliveryId`, `reason` (sanitized, truncated). |
| **webhook.retry.batch** | retryFailedDeliveries ran; optional count of retried. | info | `retried` (number). |

**Storage:** Failed delivery details (sanitized error message) are also stored in `githubWebhookDeliveries.errorMessage` for dashboard and support; logs are for streaming and alerting.

### 3.2 Analytics aggregation

| Event | When | Level | Payload (example) |
|-------|------|--------|--------------------|
| **aggregation.run** | runAggregation completed (with or without work). | info | `processed`, `daysUpdated`, `cappedDays`, `remainingDays`. |
| **aggregation.capped** | A day hit MAX_EVENTS_PER_DAY (partial aggregate). | warn | `projectId`, `date` (optional; can be inferred from run). |

### 3.3 Retention

| Event | When | Level | Payload (example) |
|-------|------|--------|--------------------|
| **retention.run** | runRetention completed. | info | `totalDeleted`, `batches`, `retentionDays`. |

### 3.4 Auth and API (optional)

- **Permission denied:** Do not log in Convex (would duplicate client errors); rely on audit log for “who did what.” If you add server-side rate limiting or abuse detection, log `warn` with `event: "auth.rate_limit"` and minimal context.
- **Query/mutation errors:** Convex logs function errors; we don’t need to re-log unless we add custom error codes and want a dedicated event type.

---

## 4. Log Format (Structured)

Use a single JSON object per line so consumers can parse and index:

```json
{"ts":1699999999999,"event":"webhook.process.failed","level":"error","message":"Webhook processing failed","deliveryId":"abc-123","reason":"Invalid signature"}
```

- **ts:** Unix ms (optional; Convex may add timestamp).
- **event:** Fixed string (event type).
- **level:** `info` | `warn` | `error`.
- **message:** Short human-readable summary.
- **…payload:** Event-specific flat fields (deliveryId, processed, totalDeleted, etc.). Keep total line under 4 KiB.

---

## 5. Monitoring and Alerting

### 5.1 Webhook failures

- **Metric:** Count of `webhook.process.failed` per hour (or count of `githubWebhookDeliveries` with `status = "failed"` in last N hours).
- **Alert:** Failure rate above threshold (e.g. > 10 in 15 min) or sustained failures for same installation.
- **Runbook:** Check `GITHUB_WEBHOOK_SECRET`, integration status, and Convex function errors; inspect `githubWebhookDeliveries` for `errorMessage`.

### 5.2 Webhook backlog

- **Metric:** Count of `githubWebhookDeliveries` with `status = "pending"` (or unaggregated `repoEvents` count).
- **Alert:** Pending deliveries > N (e.g. 100) or growing over time.
- **Runbook:** Scale or fix aggregation/processing; check Convex action concurrency and throttling.

### 5.3 Aggregation health

- **Metric:** `aggregation.run` with `remainingDays` repeatedly > 0 and/or `cappedDays` > 0.
- **Alert:** `remainingDays` or `cappedDays` consistently non-zero (backlog or hitting event cap).
- **Runbook:** Increase cron frequency or batch size if within Convex limits; consider splitting high-volume projects.

### 5.4 Retention

- **Metric:** `retention.run` completes; optional alert if run throws or returns异常.
- **Alert:** Retention job fails (function error) or returns zero deletes for many days while old data still exists (possible bug).

### 5.5 Performance (dashboard / Convex)

- **Convex dashboard:** Use Convex’s built-in function duration and error rates per function. Alert on high p99 or error spike for `dashboard.getOrgMetricsSummary`, `analytics.runAggregation`, etc.
- **Custom:** If you stream logs to Datadog/Grafana, add dashboards for event counts and latency by event type.

---

## 6. Convex-Specific Notes

- **Where logs go:** Convex runs log to the Convex dashboard (Logs tab). For production, use [Convex log streaming](https://docs.convex.dev/production/integrations/log-streams) to send logs to your provider (e.g. Datadog, Axiom).
- **Line length:** Max 4 KiB per `console.log` line. Keep payloads small; truncate long `reason` or `message` if needed.
- **No persistent log table:** Do not write general application logs to Convex tables (cost and scale). Use `githubWebhookDeliveries.errorMessage` only for failed delivery state, not as a general log store.

---

## 7. Implementation

- **Logger helper:** `convex/lib/logger.ts` exposes `logInfo`, `logWarn`, `logError` with event type and payload; serializes to one JSON line and truncates to stay under 4 KiB.
- **Call sites:** Webhook processing (accepted, failed), aggregation (run), retention (run), and optional retry batch. Use the helper so format stays consistent and new events are easy to add.

---

## 8. Summary

| Area | Log events | Alert on |
|------|------------|----------|
| **Webhooks** | delivery accepted, rejected, process failed, retry batch | High failure rate, backlog of pending |
| **Aggregation** | run summary (processed, daysUpdated, capped, remaining) | Backlog (remainingDays), capped days |
| **Retention** | run summary (totalDeleted, batches) | Job failure, zero deletes when data exists |
| **Performance** | Rely on Convex function metrics | High latency, error rate for critical functions |

Structured logs plus Convex dashboard (and optional log streaming) give a production-ready base for webhook and performance monitoring.
