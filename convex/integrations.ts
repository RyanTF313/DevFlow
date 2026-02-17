import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requirePermission, Permission } from "./lib/permissions";
import { getConvexUserOrThrow } from "./lib/auth";
import { ConflictError, NotFoundError } from "./lib/errors";

const GITHUB_INSTALL_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Resolve integration by GitHub installation id. For webhook processing only (internal).
 */
export const getByGitHubInstallationId = internalQuery({
  args: { installationId: v.string() },
  handler: async (ctx, { installationId }) => {
    return ctx.db
      .query("integrations")
      .withIndex("by_provider_installation", (q) =>
        q.eq("provider", "github").eq("providerInstallationId", installationId)
      )
      .unique();
  },
});

/**
 * List integrations for an org. Requires INTEGRATIONS_VIEW (member).
 */
export const listByOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requirePermission(ctx, orgId, Permission.INTEGRATIONS_VIEW);
    return ctx.db
      .query("integrations")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
  },
});

/**
 * Get GitHub install URL to start the OAuth flow. Requires INTEGRATIONS_CONNECT (manager).
 * Creates a short-lived pending state row; callback will look it up and complete the install.
 */
export const getGitHubInstallUrl = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requirePermission(ctx, orgId, Permission.INTEGRATIONS_CONNECT);
    const user = await getConvexUserOrThrow(ctx);
    const now = Date.now();
    const expiresAt = now + GITHUB_INSTALL_STATE_TTL_MS;

    const stateId = crypto.randomUUID();
    await ctx.db.insert("pendingGitHubInstalls", {
      id: stateId,
      orgId,
      userId: user._id,
      expiresAt,
      createdAt: now,
    });

    const slug = process.env.GITHUB_APP_SLUG ?? "your-app-slug";
    const installUrl = `https://github.com/apps/${slug}/installations/new?state=${stateId}`;
    return { installUrl };
  },
});

/**
 * Complete GitHub App installation after callback. Internal only.
 * Verifies pending state, upserts integration, writes audit, deletes pending row.
 */
export const completeGitHubInstall = internalMutation({
  args: {
    stateId: v.string(),
    installationId: v.string(),
    providerOrgName: v.optional(v.string()),
    providerOrgAvatarUrl: v.optional(v.string()),
  },
  handler: async (ctx, { stateId, installationId, providerOrgName, providerOrgAvatarUrl }) => {
    const now = Date.now();
    const pending = await ctx.db
      .query("pendingGitHubInstalls")
      .withIndex("by_state_id", (q) => q.eq("id", stateId))
      .unique();

    if (!pending) {
      throw new Error("Invalid or expired state. Please try connecting again.");
    }
    if (pending.expiresAt < now) {
      await ctx.db.delete(pending._id);
      throw new Error("State expired. Please try connecting again.");
    }

    const orgId = pending.orgId;
    const userId = pending.userId;

    // Re-verify permission (callback might be delayed)
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
      .unique();
    if (!membership) {
      await ctx.db.delete(pending._id);
      throw new Error("You are no longer a member of this organization.");
    }
    const minRole = "manager" as const;
    const order = ["viewer", "member", "manager", "admin", "owner"];
    if (order.indexOf(membership.role) < order.indexOf(minRole)) {
      await ctx.db.delete(pending._id);
      throw new Error("You do not have permission to connect integrations.");
    }

    const existing = await ctx.db
      .query("integrations")
      .withIndex("by_provider_installation", (q) =>
        q.eq("provider", "github").eq("providerInstallationId", installationId)
      )
      .unique();

    if (existing && existing.orgId !== orgId) {
      await ctx.db.delete(pending._id);
      throw new Error("This GitHub account is already connected to another organization.");
    }

    const doc = {
      orgId,
      provider: "github" as const,
      providerInstallationId: installationId,
      status: "active" as const,
      providerOrgName: providerOrgName ?? undefined,
      providerOrgAvatarUrl: providerOrgAvatarUrl ?? undefined,
      createdAt: now,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...doc,
        updatedAt: now,
        status: "active",
        providerOrgName: doc.providerOrgName,
        providerOrgAvatarUrl: doc.providerOrgAvatarUrl,
      });
    } else {
      await ctx.db.insert("integrations", doc);
    }

    await ctx.runMutation(internal.auditLogs.append, {
      orgId,
      actorId: userId,
      action: "integration.connected",
      resourceType: "integration",
      resourceId: existing?._id ?? undefined,
      metadata: { provider: "github", installationId, providerOrgName },
    });

    await ctx.db.delete(pending._id);

    const org = await ctx.db.get(orgId);
    return { orgId, orgSlug: org?.slug ?? null, success: true };
  },
});

/**
 * Disconnect an integration. Requires INTEGRATIONS_CONNECT (manager).
 */
export const disconnect = mutation({
  args: {
    orgId: v.id("organizations"),
    integrationId: v.id("integrations"),
  },
  handler: async (ctx, { orgId, integrationId }) => {
    await requirePermission(ctx, orgId, Permission.INTEGRATIONS_CONNECT);
    const user = await getConvexUserOrThrow(ctx);
    const integration = await ctx.db.get(integrationId);
    if (!integration) throw NotFoundError("Integration not found.");
    if (integration.orgId !== orgId) throw NotFoundError("Integration not found.");

    await ctx.db.patch(integrationId, { status: "revoked", updatedAt: Date.now() });

    await ctx.runMutation(internal.auditLogs.append, {
      orgId,
      actorId: user._id,
      action: "integration.disconnected",
      resourceType: "integration",
      resourceId: integrationId,
      metadata: { provider: integration.provider, installationId: integration.providerInstallationId },
    });

    return integrationId;
  },
});
