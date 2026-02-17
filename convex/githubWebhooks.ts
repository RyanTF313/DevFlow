import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { api, internal } from "./_generated/api";

/** Max payload size to store (Convex doc limit 1MB; leave headroom). */
const MAX_PAYLOAD_BYTES = 500_000;

/**
 * Idempotent insert of a webhook delivery. Returns { accepted: true } if new,
 * { accepted: false, duplicate: true } if deliveryId already exists.
 */
export const insertDelivery = internalMutation({
  args: {
    deliveryId: v.string(),
    installationId: v.string(),
    eventType: v.string(),
    rawBody: v.string(),
    signature: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("githubWebhookDeliveries")
      .withIndex("by_delivery_id", (q) => q.eq("deliveryId", args.deliveryId))
      .unique();

    if (existing) {
      return { accepted: false, duplicate: true };
    }

    await ctx.db.insert("githubWebhookDeliveries", {
      deliveryId: args.deliveryId,
      installationId: args.installationId,
      eventType: args.eventType,
      rawBody: args.rawBody,
      signature: args.signature,
      status: "pending",
      createdAt: Date.now(),
    });

    // Schedule processing so HTTP can return 200 immediately; action runs async.
    await ctx.scheduler.runAfter(0, api.githubWebhookProcessing.processDelivery, {
      deliveryId: args.deliveryId,
    });
    return { accepted: true };
  },
});

/** Resolve project by integration and repo external id (for webhook processing). */
export const listProjectsByIntegrationAndRepo = internalQuery({
  args: {
    integrationId: v.id("integrations"),
    externalId: v.string(),
  },
  handler: async (ctx, { integrationId, externalId }) => {
    return ctx.db
      .query("projects")
      .withIndex("by_integration_external_id", (q) =>
        q.eq("integrationId", integrationId).eq("externalId", externalId)
      )
      .take(1);
  },
});

/** Load delivery by id (for processing action). */
export const getDelivery = internalQuery({
  args: { deliveryId: v.string() },
  handler: async (ctx, { deliveryId }) => {
    return ctx.db
      .query("githubWebhookDeliveries")
      .withIndex("by_delivery_id", (q) => q.eq("deliveryId", deliveryId))
      .unique();
  },
});

/** Mark delivery as processed. */
export const markProcessed = internalMutation({
  args: { deliveryId: v.string() },
  handler: async (ctx, { deliveryId }) => {
    const row = await ctx.db
      .query("githubWebhookDeliveries")
      .withIndex("by_delivery_id", (q) => q.eq("deliveryId", deliveryId))
      .unique();
    if (row && row.status === "pending") {
      await ctx.db.patch(row._id, { status: "processed", attemptedAt: Date.now() });
    }
  },
});

/** Mark delivery as failed (for retries later). */
export const markFailed = internalMutation({
  args: { deliveryId: v.string(), errorMessage: v.string() },
  handler: async (ctx, { deliveryId, errorMessage }) => {
    const row = await ctx.db
      .query("githubWebhookDeliveries")
      .withIndex("by_delivery_id", (q) => q.eq("deliveryId", deliveryId))
      .unique();
    if (row && row.status === "pending") {
      await ctx.db.patch(row._id, {
        status: "failed",
        errorMessage,
        attemptedAt: Date.now(),
      });
    }
  },
});

/** Reset failed deliveries to pending for retry; returns deliveryIds that were reset. */
export const resetFailedForRetry = internalMutation({
  args: {
    maxCount: v.optional(v.number()),
    minAgeMs: v.optional(v.number()),
  },
  handler: async (ctx, { maxCount = 10, minAgeMs = 60_000 }) => {
    const cutoff = Date.now() - minAgeMs;
    const failed = await ctx.db
      .query("githubWebhookDeliveries")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .take(maxCount * 2);
    const resetIds: string[] = [];
    for (const row of failed) {
      if (resetIds.length >= maxCount) break;
      const attempted = row.attemptedAt ?? 0;
      if (attempted < cutoff) {
        await ctx.db.patch(row._id, { status: "pending", errorMessage: undefined });
        resetIds.push(row.deliveryId);
      }
    }
    return { deliveryIds: resetIds };
  },
});

/** Idempotent insert into repoEvents (by deliveryId). */
export const insertRepoEvent = internalMutation({
  args: {
    orgId: v.id("organizations"),
    integrationId: v.id("integrations"),
    projectId: v.optional(v.id("projects")),
    deliveryId: v.string(),
    eventType: v.string(),
    externalEventId: v.optional(v.string()),
    repoFullName: v.optional(v.string()),
    payload: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("repoEvents")
      .withIndex("by_delivery_id", (q) => q.eq("deliveryId", args.deliveryId))
      .unique();
    if (existing) return existing._id;

    const payloadTruncated =
      args.payload.length > MAX_PAYLOAD_BYTES
        ? args.payload.slice(0, MAX_PAYLOAD_BYTES) + "\n…[truncated]"
        : args.payload;

    const now = Date.now();
    return await ctx.db.insert("repoEvents", {
      orgId: args.orgId,
      integrationId: args.integrationId,
      projectId: args.projectId,
      deliveryId: args.deliveryId,
      eventType: args.eventType,
      externalEventId: args.externalEventId,
      repoFullName: args.repoFullName,
      payload: payloadTruncated,
      createdAt: now,
      aggregatedAt: 0, // 0 = unaggregated; index by_aggregated_created used by aggregation job
    });
  },
});
