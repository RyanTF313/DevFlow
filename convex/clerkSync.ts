/**
 * Internal mutations for syncing Clerk webhook events to Convex.
 * Called only from the Clerk webhook HTTP action; do not expose to the client.
 */

import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

/** Map Clerk org role to our membership role. */
function mapRole(clerkRole: string): "owner" | "admin" | "manager" | "member" | "viewer" {
  const r = clerkRole?.toLowerCase() ?? "";
  if (r === "owner" || r === "org:owner") return "owner";
  if (r === "admin" || r === "org:admin") return "admin";
  if (r === "manager" || r === "org:manager") return "manager";
  if (r === "viewer" || r === "org:viewer") return "viewer";
  return "member";
}

export const syncUser = internalMutation({
  args: {
    clerkUserId: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        email: args.email,
        name: args.name,
        imageUrl: args.imageUrl,
        updatedAt: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("users", {
      clerkUserId: args.clerkUserId,
      email: args.email,
      name: args.name,
      imageUrl: args.imageUrl,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const syncOrganization = internalMutation({
  args: {
    clerkOrgId: v.string(),
    name: v.string(),
    slug: v.string(),
    imageUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("organizations")
      .withIndex("by_clerk_org_id", (q) => q.eq("clerkOrgId", args.clerkOrgId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: args.name,
        slug: args.slug,
        imageUrl: args.imageUrl,
        updatedAt: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("organizations", {
      clerkOrgId: args.clerkOrgId,
      name: args.name,
      slug: args.slug,
      imageUrl: args.imageUrl,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Delete an organization and all dependent data (Clerk webhook organization.deleted).
 * Cascade order: project metrics/deployments → repoEvents → auditLogs → projects →
 * integrations → pendingGitHubInstalls → invitations → memberships → org.
 */
export const deleteOrganization = internalMutation({
  args: { clerkOrgId: v.string() },
  handler: async (ctx, { clerkOrgId }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_clerk_org_id", (q) => q.eq("clerkOrgId", clerkOrgId))
      .unique();
    if (!org) return;

    const orgId = org._id;

    // Projects for this org (needed to delete project-scoped data)
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();

    for (const project of projects) {
      const projectId = project._id;
      const metrics = await ctx.db
        .query("projectDailyMetrics")
        .withIndex("by_project_date", (q) => q.eq("projectId", projectId))
        .collect();
      for (const m of metrics) await ctx.db.delete(m._id);
      const deployments = await ctx.db
        .query("deployments")
        .withIndex("by_project_deployed", (q) => q.eq("projectId", projectId))
        .collect();
      for (const d of deployments) await ctx.db.delete(d._id);
      const devMetrics = await ctx.db
        .query("developerDailyMetrics")
        .withIndex("by_project_date", (q) => q.eq("projectId", projectId))
        .collect();
      for (const dm of devMetrics) await ctx.db.delete(dm._id);
    }

    const repoEvents = await ctx.db
      .query("repoEvents")
      .withIndex("by_org_created", (q) => q.eq("orgId", orgId))
      .collect();
    for (const e of repoEvents) await ctx.db.delete(e._id);

    const auditLogs = await ctx.db
      .query("auditLogs")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    for (const a of auditLogs) await ctx.db.delete(a._id);

    for (const project of projects) await ctx.db.delete(project._id);

    const integrations = await ctx.db
      .query("integrations")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    for (const i of integrations) await ctx.db.delete(i._id);

    const pending = await ctx.db
      .query("pendingGitHubInstalls")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    for (const p of pending) await ctx.db.delete(p._id);

    const invitations = await ctx.db
      .query("invitations")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    for (const inv of invitations) await ctx.db.delete(inv._id);

    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    for (const m of memberships) await ctx.db.delete(m._id);

    await ctx.db.delete(orgId);
  },
});

export const syncMembership = internalMutation({
  args: {
    clerkMembershipId: v.string(),
    clerkOrgId: v.string(),
    clerkUserId: v.string(),
    role: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_clerk_org_id", (q) => q.eq("clerkOrgId", args.clerkOrgId))
      .unique();
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
      .unique();
    if (!org || !user) return;
    const roleMapped = mapRole(args.role);
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        role: roleMapped,
        clerkMembershipId: args.clerkMembershipId,
        updatedAt: now,
      });
      return;
    }
    await ctx.db.insert("memberships", {
      orgId: org._id,
      userId: user._id,
      role: roleMapped,
      clerkMembershipId: args.clerkMembershipId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const removeMembership = internalMutation({
  args: { clerkOrgId: v.string(), clerkUserId: v.string() },
  handler: async (ctx, { clerkOrgId, clerkUserId }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_clerk_org_id", (q) => q.eq("clerkOrgId", clerkOrgId))
      .unique();
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
      .unique();
    if (!org || !user) return;
    const m = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
      .unique();
    if (m) await ctx.db.delete(m._id);
  },
});
