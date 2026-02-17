import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auditActionValidator } from "./schema";
import { requirePermission, Permission } from "./lib/permissions";

const MAX_AUDIT_DAYS = 90;
const MAX_AUDIT_PAGE_SIZE = 50;

/**
 * Append an audit log entry. Only call from other Convex mutations (internal).
 * Do not expose to the client.
 */
export const append = internalMutation({
  args: {
    orgId: v.id("organizations"),
    actorId: v.id("users"),
    action: auditActionValidator,
    resourceType: v.string(),
    resourceId: v.optional(v.string()),
    metadata: v.optional(v.record(v.string(), v.any())),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("auditLogs", {
      orgId: args.orgId,
      actorId: args.actorId,
      action: args.action,
      resourceType: args.resourceType,
      resourceId: args.resourceId,
      metadata: args.metadata,
      createdAt: Date.now(),
    });
  },
});

/**
 * List audit log entries for an org with time bounds and pagination.
 * Requires AUDIT_VIEW. Max 90 days range; page size capped at 50.
 */
export const listByOrg = query({
  args: {
    orgSlug: v.string(),
    sinceMs: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { orgSlug, sinceMs, limit }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return [];
    await requirePermission(ctx, org._id, Permission.AUDIT_VIEW);

    const now = Date.now();
    const maxRangeMs = MAX_AUDIT_DAYS * 86400 * 1000;
    const since = sinceMs ?? now - maxRangeMs;
    const effectiveSince = Math.max(since, now - maxRangeMs);
    const take = Math.min(limit ?? MAX_AUDIT_PAGE_SIZE, MAX_AUDIT_PAGE_SIZE);

    return ctx.db
      .query("auditLogs")
      .withIndex("by_org_creation_time", (q) =>
        q.eq("orgId", org._id).gte("createdAt", effectiveSince)
      )
      .order("desc")
      .take(take);
  },
});
