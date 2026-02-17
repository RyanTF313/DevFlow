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

export const deleteOrganization = internalMutation({
  args: { clerkOrgId: v.string() },
  handler: async (ctx, { clerkOrgId }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_clerk_org_id", (q) => q.eq("clerkOrgId", clerkOrgId))
      .unique();
    if (!org) return;
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    for (const m of memberships) await ctx.db.delete(m._id);
    const invitations = await ctx.db
      .query("invitations")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    for (const inv of invitations) await ctx.db.delete(inv._id);
    await ctx.db.delete(org._id);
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
