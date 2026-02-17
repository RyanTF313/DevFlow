import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { getMembershipIfAllowed, requirePermission, Permission } from "./lib/permissions";
import { getCurrentUser, getConvexUserOrThrow } from "./lib/auth";
import { ConflictError, NotFoundError } from "./lib/errors";

/**
 * Get org by slug (e.g. for layout). Requires ORG_VIEW_SETTINGS (any member).
 */
export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ORG_VIEW_SETTINGS);
    return org;
  },
});

/**
 * Returns which nav-relevant permissions the current user has in the org.
 * Use in the sidebar to show/hide links (e.g. Analytics, Audit) by RBAC.
 */
export const getOrgNavPermissions = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!org) return null;
    const [analytics, audit, projects, integrations] = await Promise.all([
      getMembershipIfAllowed(ctx, org._id, Permission.ANALYTICS_VIEW),
      getMembershipIfAllowed(ctx, org._id, Permission.AUDIT_VIEW),
      getMembershipIfAllowed(ctx, org._id, Permission.PROJECTS_VIEW),
      getMembershipIfAllowed(ctx, org._id, Permission.INTEGRATIONS_VIEW),
    ]);
    return {
      canViewAnalytics: analytics !== null,
      canViewAudit: audit !== null,
      canViewProjects: projects !== null,
      canViewIntegrations: integrations !== null,
    };
  },
});

/**
 * List members for an org (for Team page). Requires ORG_VIEW_SETTINGS (any member, including viewer).
 * Returns memberships with user name and email.
 */
export const listMembersByOrg = query({
  args: { orgSlug: v.string() },
  handler: async (ctx, { orgSlug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return [];
    await requirePermission(ctx, org._id, Permission.ORG_VIEW_SETTINGS);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    const withUsers = await Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return {
          _id: m._id,
          userId: m.userId,
          role: m.role,
          email: user?.email ?? null,
          name: user?.name ?? null,
        };
      })
    );
    return withUsers;
  },
});

/**
 * List orgs the current user belongs to (for org switcher). No orgId needed; uses membership by user.
 */
export const listMyOrgs = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    const orgs = await Promise.all(
      memberships.map((m) => ctx.db.get(m.orgId))
    );
    return orgs.filter(Boolean);
  },
});

/**
 * Update org settings (name, slug, image). Requires ORG_UPDATE_SETTINGS (admin).
 */
export const updateSettings = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.optional(v.string()),
    slug: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
  },
  handler: async (ctx, { orgId, ...updates }) => {
    await requirePermission(ctx, orgId, Permission.ORG_UPDATE_SETTINGS);
    const org = await ctx.db.get(orgId);
    if (!org) throw NotFoundError("Organization not found.");
    const user = await getConvexUserOrThrow(ctx);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.imageUrl !== undefined) patch.imageUrl = updates.imageUrl;
    if (updates.slug !== undefined) {
      const existing = await ctx.db
        .query("organizations")
        .withIndex("by_slug", (q) => q.eq("slug", updates.slug!))
        .unique();
      if (existing && existing._id !== orgId) {
        throw ConflictError(`Slug "${updates.slug}" is already in use.`);
      }
      patch.slug = updates.slug;
    }
    await ctx.db.patch(orgId, patch);

    await ctx.runMutation(internal.auditLogs.append, {
      orgId,
      actorId: user._id,
      action: "org.settings_updated",
      resourceType: "organization",
      resourceId: orgId,
      metadata: { slug: org.slug },
    });

    return orgId;
  },
});

/**
 * Delete organization. Owner-only (ORG_DELETE).
 * Fails if org has any projects or integrations. Deletes invitations and memberships then org.
 */
export const remove = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requirePermission(ctx, orgId, Permission.ORG_DELETE);
    const org = await ctx.db.get(orgId);
    if (!org) throw NotFoundError("Organization not found.");
    const user = await getConvexUserOrThrow(ctx);

    const [projectsCount, integrationsCount] = await Promise.all([
      ctx.db.query("projects").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(1),
      ctx.db.query("integrations").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(1),
    ]);
    if (projectsCount.length > 0 || integrationsCount.length > 0) {
      throw ConflictError(
        "Remove all projects and integrations before deleting the organization."
      );
    }

    await ctx.runMutation(internal.auditLogs.append, {
      orgId,
      actorId: user._id,
      action: "org.deleted",
      resourceType: "organization",
      resourceId: orgId,
      metadata: { slug: org.slug, name: org.name },
    });

    const invitations = await ctx.db.query("invitations").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    for (const inv of invitations) {
      await ctx.db.delete(inv._id);
    }
    const memberships = await ctx.db.query("memberships").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    for (const m of memberships) {
      await ctx.db.delete(m._id);
    }

    await ctx.db.delete(orgId);
    return orgId;
  },
});
