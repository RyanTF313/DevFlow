/**
 * Analytics aggregation: repoEvents → projectDailyMetrics.
 * Run by cron (e.g. every 15 min). Idempotent "recompute day" per (projectId, date).
 */

import { action } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { logInfo } from "./lib/logger";

// ----- Event parsing (GitHub payloads) -----

const AGGREGATED_SENTINEL = 0; // repoEvents.aggregatedAt === 0 means not yet aggregated

/** Convex mutation limit: documents written ≤ 16,000. We write 1 metrics row + N event patches. */
const MAX_EVENTS_PER_DAY = 15_000;
/** Cap distinct (projectId, date) per run to avoid action timeout and ensure steady progress. */
const MAX_DAYS_PER_RUN = 25;

/** Valid UTC date YYYY-MM-DD for aggregation buckets. */
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
function isValidDateString(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) return false;
  const t = new Date(dateStr + "T00:00:00.000Z").getTime();
  return Number.isFinite(t);
}

interface DailyCounts {
  prsOpened: number;
  prsMerged: number;
  prsClosed: number;
  commits: number;
  deployments: number;
  totalPrCycleTimeMs: number;
  prsWithCycleTime: number;
  reviewsSubmitted: number;
}

function emptyDailyCounts(): DailyCounts {
  return {
    prsOpened: 0,
    prsMerged: 0,
    prsClosed: 0,
    commits: 0,
    deployments: 0,
    totalPrCycleTimeMs: 0,
    prsWithCycleTime: 0,
    reviewsSubmitted: 0,
  };
}

function isDefaultBranchPush(ref: string | undefined, defaultBranch: string | undefined): boolean {
  if (!ref || !defaultBranch) return false;
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
  return branch === defaultBranch || branch === "main" || branch === "master";
}

function parseEventPayload(eventType: string, payloadStr: string): Partial<DailyCounts> | null {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(payloadStr) as Record<string, unknown>;
  } catch {
    return null;
  }

  const out = emptyDailyCounts();

  if (eventType === "push") {
    const commits = Array.isArray((payload as { commits?: unknown }).commits)
      ? (payload as { commits: unknown[] }).commits.length
      : 1;
    out.commits = commits;
    const ref = typeof (payload as { ref?: unknown }).ref === "string" ? (payload as { ref: string }).ref : undefined;
    const repo = (payload as { repository?: { default_branch?: unknown } }).repository;
    const defaultBranch =
      repo && typeof repo === "object" && typeof (repo as { default_branch?: string }).default_branch === "string"
        ? (repo as { default_branch: string }).default_branch
        : undefined;
    if (isDefaultBranchPush(ref, defaultBranch)) out.deployments = 1;
    return out;
  }

  if (eventType === "pull_request") {
    const action = typeof (payload as { action?: unknown }).action === "string" ? (payload as { action: string }).action : undefined;
    const pr = (payload as { pull_request?: Record<string, unknown> }).pull_request;
    if (!pr || typeof pr !== "object") return null;
    const merged = pr.merged === true;
    const mergedAt = typeof pr.merged_at === "string" ? pr.merged_at : undefined;
    const createdAt = typeof pr.created_at === "string" ? pr.created_at : undefined;

    if (action === "opened") {
      out.prsOpened = 1;
      return out;
    }
    if (action === "closed") {
      if (merged) {
        out.prsMerged = 1;
        if (mergedAt && createdAt) {
          const ms = new Date(mergedAt).getTime() - new Date(createdAt).getTime();
          if (Number.isFinite(ms) && ms >= 0) {
            out.totalPrCycleTimeMs = ms;
            out.prsWithCycleTime = 1;
          }
        }
      } else {
        out.prsClosed = 1;
      }
      return out;
    }
    return null;
  }

  if (eventType === "pull_request_review") {
    const action = typeof (payload as { action?: unknown }).action === "string" ? (payload as { action: string }).action : undefined;
    if (action === "submitted") {
      out.reviewsSubmitted = 1;
      return out;
    }
    return null;
  }

  return null;
}

function mergeCounts(acc: DailyCounts, delta: Partial<DailyCounts>): void {
  if (delta.prsOpened != null) acc.prsOpened += delta.prsOpened;
  if (delta.prsMerged != null) acc.prsMerged += delta.prsMerged;
  if (delta.prsClosed != null) acc.prsClosed += delta.prsClosed;
  if (delta.commits != null) acc.commits += delta.commits;
  if (delta.deployments != null) acc.deployments += delta.deployments;
  if (delta.totalPrCycleTimeMs != null) acc.totalPrCycleTimeMs += delta.totalPrCycleTimeMs;
  if (delta.prsWithCycleTime != null) acc.prsWithCycleTime += delta.prsWithCycleTime;
  if (delta.reviewsSubmitted != null) acc.reviewsSubmitted += delta.reviewsSubmitted;
}

// ----- Internal: fetch batch of unaggregated events -----

const BATCH_SIZE = 300;

export const getUnaggregatedBatch = internalQuery({
  args: {},
  handler: async (ctx) => {
    const events = await ctx.db
      .query("repoEvents")
      .withIndex("by_aggregated_created", (q) => q.eq("aggregatedAt", AGGREGATED_SENTINEL))
      .order("asc")
      .take(BATCH_SIZE);
    return events.map((e) => ({
      _id: e._id,
      projectId: e.projectId,
      createdAt: e.createdAt,
      eventType: e.eventType,
      payload: e.payload,
    }));
  },
});

// ----- Internal: recompute one (projectId, date) and mark events aggregated -----

function dayBounds(dateStr: string): { startMs: number; endMs: number } | null {
  if (!isValidDateString(dateStr)) return null;
  const start = new Date(dateStr + "T00:00:00.000Z").getTime();
  const end = start + 86400 * 1000;
  return { startMs: start, endMs: end };
}

export const aggregateProjectDay = internalMutation({
  args: {
    projectId: v.id("projects"),
    date: v.string(),
  },
  handler: async (ctx, { projectId, date }) => {
    const bounds = dayBounds(date);
    if (!bounds) {
      throw new Error(`Invalid date for aggregation: expected YYYY-MM-DD, got "${date}"`);
    }
    const { startMs, endMs } = bounds;
    const events = await ctx.db
      .query("repoEvents")
      .withIndex("by_project_created", (q) =>
        q.eq("projectId", projectId).gte("createdAt", startMs).lt("createdAt", endMs)
      )
      .take(MAX_EVENTS_PER_DAY);

    const counts = emptyDailyCounts();
    for (const e of events) {
      const delta = parseEventPayload(e.eventType, e.payload);
      if (delta) mergeCounts(counts, delta);
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("projectDailyMetrics")
      .withIndex("by_project_date", (q) => q.eq("projectId", projectId).eq("date", date))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        prsOpened: counts.prsOpened,
        prsMerged: counts.prsMerged,
        prsClosed: counts.prsClosed,
        commits: counts.commits,
        deployments: counts.deployments,
        totalPrCycleTimeMs: counts.totalPrCycleTimeMs,
        prsWithCycleTime: counts.prsWithCycleTime,
        reviewsSubmitted: counts.reviewsSubmitted,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("projectDailyMetrics", {
        projectId,
        date,
        prsOpened: counts.prsOpened,
        prsMerged: counts.prsMerged,
        prsClosed: counts.prsClosed,
        commits: counts.commits,
        deployments: counts.deployments,
        totalPrCycleTimeMs: counts.totalPrCycleTimeMs,
        prsWithCycleTime: counts.prsWithCycleTime,
        reviewsSubmitted: counts.reviewsSubmitted,
        updatedAt: now,
      });
    }

    for (const e of events) {
      await ctx.db.patch(e._id, { aggregatedAt: now });
    }

    return {
      eventsMarked: events.length,
      capped: events.length >= MAX_EVENTS_PER_DAY,
    };
  },
});

// ----- Action: run aggregation (called by cron) -----

type UnaggregatedBatchItem = {
  _id: Id<"repoEvents">;
  projectId?: Id<"projects">;
  createdAt: number;
  eventType: string;
  payload: string;
};

export const runAggregation = action({
  args: {},
  handler: async (ctx): Promise<{ processed: number; daysUpdated: number; cappedDays?: number; remainingDays?: number }> => {
    const batch: UnaggregatedBatchItem[] = await ctx.runQuery(internal.analytics.getUnaggregatedBatch, {});
    if (batch.length === 0) {
      return { processed: 0, daysUpdated: 0 };
    }

    const groups = new Map<string, { projectId: Id<"projects">; date: string }>();
    for (const e of batch) {
      if (!e.projectId) continue;
      const date = new Date(e.createdAt).toISOString().slice(0, 10);
      const key = `${e.projectId}:${date}`;
      if (!groups.has(key)) groups.set(key, { projectId: e.projectId, date });
    }

    const toProcess = Array.from(groups.values()).slice(0, MAX_DAYS_PER_RUN);
    let daysUpdated = 0;
    let cappedDays = 0;
    for (const { projectId, date } of toProcess) {
      const result = await ctx.runMutation(internal.analytics.aggregateProjectDay, {
        projectId,
        date,
      });
      daysUpdated += 1;
      if (result.capped) cappedDays += 1;
    }

    if (daysUpdated > 0 || batch.length > 0) {
      logInfo({
        event: "aggregation.run",
        message: "Aggregation run completed",
        processed: batch.length,
        daysUpdated,
        cappedDays,
        remainingDays: groups.size - toProcess.length,
      });
    }

    return {
      processed: batch.length,
      daysUpdated,
      cappedDays,
      remainingDays: groups.size - toProcess.length,
    };
  },
});

// -----------------------------------------------------------------------------
// Retention: delete old repoEvents to cap storage (see docs/BACKGROUND_AGGREGATION.md)
// -----------------------------------------------------------------------------

const RETENTION_BATCH_SIZE = 500;
const DEFAULT_RETENTION_DAYS = 90;

export const deleteOldRepoEventsBatch = internalMutation({
  args: {
    cutoffBeforeMs: v.number(),
    maxDeletes: v.optional(v.number()),
  },
  handler: async (ctx, { cutoffBeforeMs, maxDeletes = RETENTION_BATCH_SIZE }) => {
    const batch = await ctx.db
      .query("repoEvents")
      .withIndex("by_created", (q) => q.lt("createdAt", cutoffBeforeMs))
      .take(maxDeletes);
    for (const doc of batch) {
      await ctx.db.delete(doc._id);
    }
    return { deleted: batch.length };
  },
});

export const runRetention = action({
  args: {
    retentionDays: v.optional(v.number()),
    maxBatches: v.optional(v.number()),
  },
  handler: async (ctx, { retentionDays = DEFAULT_RETENTION_DAYS, maxBatches = 20 }) => {
    const cutoff = Date.now() - retentionDays * 86400 * 1000;
    let totalDeleted = 0;
    let batches = 0;
    while (batches < maxBatches) {
      const result = await ctx.runMutation(internal.analytics.deleteOldRepoEventsBatch, {
        cutoffBeforeMs: cutoff,
        maxDeletes: RETENTION_BATCH_SIZE,
      });
      totalDeleted += result.deleted;
      batches += 1;
      if (result.deleted === 0) break;
    }
    logInfo({
      event: "retention.run",
      message: "Retention run completed",
      totalDeleted,
      batches,
      retentionDays,
    });
    return { totalDeleted, batches };
  },
});
