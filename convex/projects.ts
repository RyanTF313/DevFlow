import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requirePermission, Permission } from "./lib/permissions";
import { getConvexUserOrThrow } from "./lib/auth";
import { ConflictError, ForbiddenError, NotFoundError } from "./lib/errors";

/** Max page size for list queries. */
export const PROJECTS_PAGE_SIZE = 50;

/**
 * List active projects for an org. Requires PROJECTS_VIEW (viewer).
 * Paginated: use limit (default 50) and cursor for large orgs.
 */
export const listByOrg = query({
  args: {
    orgSlug: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { orgSlug, limit }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return [];
    await requirePermission(ctx, org._id, Permission.PROJECTS_VIEW);
    const take = Math.min(limit ?? PROJECTS_PAGE_SIZE, 100);
    return ctx.db
      .query("projects")
      .withIndex("by_org_active", (q) =>
        q.eq("orgId", org._id).eq("isActive", true)
      )
      .take(take);
  },
});

/**
 * Get one project by org and slug. Requires PROJECTS_VIEW.
 */
export const getByOrgAndSlug = query({
  args: { orgId: v.id("organizations"), slug: v.string() },
  handler: async (ctx, { orgId, slug }) => {
    await requirePermission(ctx, orgId, Permission.PROJECTS_VIEW);
    return ctx.db
      .query("projects")
      .withIndex("by_org_slug", (q) => q.eq("orgId", orgId).eq("slug", slug))
      .unique();
  },
});

/**
 * Create a project. Requires PROJECTS_WRITE (manager).
 * Validates that integration belongs to the org.
 */
export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    integrationId: v.id("integrations"),
    name: v.string(),
    slug: v.string(),
    externalId: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.orgId, Permission.PROJECTS_WRITE);
    const user = await getConvexUserOrThrow(ctx);
    const now = Date.now();

    const integration = await ctx.db.get(args.integrationId);
    if (!integration) {
      throw NotFoundError("Integration not found.");
    }
    if (integration.orgId !== args.orgId) {
      throw ForbiddenError();
    }

    const existing = await ctx.db
      .query("projects")
      .withIndex("by_org_slug", (q) =>
        q.eq("orgId", args.orgId).eq("slug", args.slug)
      )
      .unique();
    if (existing) {
      throw ConflictError(`A project with slug "${args.slug}" already exists in this organization.`);
    }

    const projectId = await ctx.db.insert("projects", {
      orgId: args.orgId,
      integrationId: args.integrationId,
      name: args.name,
      slug: args.slug,
      externalId: args.externalId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.runMutation(internal.auditLogs.append, {
      orgId: args.orgId,
      actorId: user._id,
      action: "project.created",
      resourceType: "project",
      resourceId: projectId,
      metadata: { slug: args.slug, name: args.name },
    });

    return projectId;
  },
});

/**
 * Update a project. Requires PROJECTS_WRITE. Caller must be in same org as the project.
 */
export const update = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.optional(v.string()),
    slug: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, { projectId, ...updates }) => {
    const project = await ctx.db.get(projectId);
    if (!project) throw NotFoundError("Project not found.");
    await requirePermission(ctx, project.orgId, Permission.PROJECTS_WRITE);
    const user = await getConvexUserOrThrow(ctx);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.isActive !== undefined) patch.isActive = updates.isActive;
    if (updates.slug !== undefined) {
      const existing = await ctx.db
        .query("projects")
        .withIndex("by_org_slug", (q) =>
          q.eq("orgId", project.orgId).eq("slug", updates.slug!)
        )
        .unique();
      if (existing && existing._id !== projectId) {
        throw ConflictError(`Another project already uses slug "${updates.slug}".`);
      }
      patch.slug = updates.slug;
    }
    await ctx.db.patch(projectId, patch);

    await ctx.runMutation(internal.auditLogs.append, {
      orgId: project.orgId,
      actorId: user._id,
      action: "project.updated",
      resourceType: "project",
      resourceId: projectId,
      metadata: { slug: project.slug },
    });

    return projectId;
  },
});

/**
 * Delete a project (or deactivate). Requires PROJECTS_WRITE.
 */
export const remove = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const project = await ctx.db.get(projectId);
    if (!project) throw NotFoundError("Project not found.");
    await requirePermission(ctx, project.orgId, Permission.PROJECTS_WRITE);
    const user = await getConvexUserOrThrow(ctx);

    await ctx.db.patch(projectId, { isActive: false, updatedAt: Date.now() });

    await ctx.runMutation(internal.auditLogs.append, {
      orgId: project.orgId,
      actorId: user._id,
      action: "project.deleted",
      resourceType: "project",
      resourceId: projectId,
      metadata: { slug: project.slug, name: project.name },
    });

    return projectId;
  },
});
