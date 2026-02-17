"use node";

import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import crypto from "crypto";
import { logError, logInfo } from "./lib/logger";

/** Max length of error message stored in DB; avoid stack traces and internal detail. */
const MAX_STORED_ERROR_BYTES = 500;

/**
 * Sanitize error message for storage: truncate, single line. Prevents leaking stack traces
 * or internal IDs into githubWebhookDeliveries.errorMessage (visible in dashboards).
 */
function sanitizeErrorMessage(message: string): string {
  const oneLine = message.replace(/\s+/g, " ").trim();
  if (oneLine.length <= MAX_STORED_ERROR_BYTES) return oneLine;
  return oneLine.slice(0, MAX_STORED_ERROR_BYTES - 3) + "...";
}

/**
 * Verify GitHub webhook signature (HMAC-SHA256).
 * See https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
 */
function verifySignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature.startsWith("sha256=")) return false;
  const expected = signature.slice(7);
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(rawBody);
  const actual = hmac.digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}

/**
 * Process a single webhook delivery: verify signature, resolve org/integration, write to repoEvents.
 * Idempotent: skips if already processed; repoEvents insert is also idempotent by deliveryId.
 * Called from HTTP handler after inserting the delivery (or from a retry job for status=failed).
 */
export const processDelivery = action({
  args: { deliveryId: v.string() },
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.runQuery(internal.githubWebhooks.getDelivery, { deliveryId });
    if (!delivery) return;
    if (delivery.status !== "pending") return;

    const secret = process.env.GITHUB_WEBHOOK_SECRET;
    if (!secret) {
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: "GITHUB_WEBHOOK_SECRET not configured",
      });
      return;
    }

    if (!verifySignature(delivery.rawBody, delivery.signature, secret)) {
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: "Invalid signature",
      });
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(delivery.rawBody) as Record<string, unknown>;
    } catch {
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: "Invalid JSON body",
      });
      return;
    }

    const installationId =
      typeof (payload as Record<string, unknown>).installation === "object" &&
      (payload as Record<string, unknown>).installation !== null
        ? String((payload as { installation: { id: unknown } }).installation.id)
        : null;

    if (!installationId) {
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: "Missing installation.id in payload",
      });
      return;
    }

    const integration = await ctx.runQuery(internal.integrations.getByGitHubInstallationId, {
      installationId,
    });
    if (!integration || integration.status !== "active") {
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: "Installation not found or inactive",
      });
      return;
    }

    const repo = (payload as { repository?: { full_name?: unknown } }).repository;
    const repoFullName =
      repo && typeof repo === "object" && typeof repo.full_name === "string"
        ? repo.full_name
        : undefined;

    // Optional: resolve projectId by integrationId + repo full_name (externalId)
    let projectId: Id<"projects"> | undefined;
    if (repoFullName) {
      const projects = await ctx.runQuery(internal.githubWebhooks.listProjectsByIntegrationAndRepo, {
        integrationId: integration._id,
        externalId: repoFullName,
      });
      projectId = projects[0]?._id;
    }

    const externalEventId =
      typeof (payload as { number?: unknown }).number === "number"
        ? String((payload as { number: number }).number)
        : undefined;

    try {
      await ctx.runMutation(internal.githubWebhooks.insertRepoEvent, {
        orgId: integration.orgId,
        integrationId: integration._id,
        projectId: projectId ?? undefined,
        deliveryId,
        eventType: delivery.eventType,
        externalEventId,
        repoFullName,
        payload: delivery.rawBody,
      });
      await ctx.runMutation(internal.githubWebhooks.markProcessed, { deliveryId });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : "Unknown error";
      const sanitized = sanitizeErrorMessage(rawMessage);
      logError({
        event: "webhook.process.failed",
        message: "Webhook processing failed",
        deliveryId,
        reason: sanitized,
      });
      await ctx.runMutation(internal.githubWebhooks.markFailed, {
        deliveryId,
        errorMessage: sanitized,
      });
      throw err;
    }
  },
});

/**
 * Retry failed webhook deliveries. Call from a cron (e.g. every 5 min).
 * Resets failed deliveries older than minAgeMs to pending and processes them.
 */
export const retryFailedDeliveries = action({
  args: {
    maxCount: v.optional(v.number()),
    minAgeMs: v.optional(v.number()),
  },
  handler: async (ctx, { maxCount = 10, minAgeMs = 60_000 }): Promise<{ retried: number }> => {
    const { deliveryIds }: { deliveryIds: string[] } = await ctx.runMutation(internal.githubWebhooks.resetFailedForRetry, {
      maxCount,
      minAgeMs,
    });
    for (const deliveryId of deliveryIds) {
      await ctx.runAction(api.githubWebhookProcessing.processDelivery, { deliveryId });
    }
    if (deliveryIds.length > 0) {
      logInfo({
        event: "webhook.retry.batch",
        message: "Retry batch executed",
        retried: deliveryIds.length,
      });
    }
    return { retried: deliveryIds.length };
  },
});
