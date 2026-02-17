import { cronJobs } from "convex/server";
import { api } from "./_generated/api";

const crons = cronJobs();

/**
 * Retry failed GitHub webhook deliveries every 5 minutes.
 * Resets failed rows (older than 1 min) to pending and reprocesses them.
 */
crons.interval(
  "retry failed GitHub webhook deliveries",
  { minutes: 5 },
  api.githubWebhookProcessing.retryFailedDeliveries,
  { maxCount: 10, minAgeMs: 60_000 }
);

/**
 * Aggregate repoEvents into projectDailyMetrics every 15 minutes.
 * Idempotent: processes unaggregated events (aggregatedAt === 0), recomputes full day per (projectId, date).
 */
crons.interval(
  "aggregate repo events to daily metrics",
  { minutes: 15 },
  api.analytics.runAggregation,
  {}
);

/**
 * Retention: delete repoEvents older than 90 days (batch delete, max 20 batches per run).
 * Runs daily to cap storage; see docs/BACKGROUND_AGGREGATION.md.
 */
crons.interval(
  "retention: delete old repo events",
  { hours: 24 },
  api.analytics.runRetention,
  { retentionDays: 90, maxBatches: 20 }
);

export default crons;
