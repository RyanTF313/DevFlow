/**
 * Real-time analytics dashboard queries.
 * Time filters (startDate/endDate), project and contributor breakdowns.
 * All reads use indexes; auth via ANALYTICS_VIEW on org.
 */

import { query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requirePermission, Permission } from "./lib/permissions";

// -----------------------------------------------------------------------------
// Time filter validation (YYYY-MM-DD, bounded range)
// -----------------------------------------------------------------------------

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;
const MAX_PROJECTS_SUMMARY = 50;
const MAX_RECENT_DEPLOYMENTS = 100;
const MAX_ORG_SLUG_LENGTH = 128;

function isValidOrgSlug(slug: string): boolean {
  return typeof slug === "string" && slug.length > 0 && slug.length <= MAX_ORG_SLUG_LENGTH;
}

function parseDate(s: string): number | null {
  if (!DATE_REGEX.test(s)) return null;
  const t = new Date(s + "T00:00:00.000Z").getTime();
  return Number.isFinite(t) ? t : null;
}

function validateDateRange(startDate: string, endDate: string): { start: string; end: string } | null {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (start === null || end === null || start > end) return null;
  const days = (end - start) / (86400 * 1000) + 1;
  if (days > MAX_RANGE_DAYS) return null;
  return { start: startDate, end: endDate };
}

// -----------------------------------------------------------------------------
// Project metrics: one project, date range (index: by_project_date)
// -----------------------------------------------------------------------------

export const getProjectMetricsRange = query({
  args: {
    orgSlug: v.string(),
    projectId: v.id("projects"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { orgSlug, projectId, startDate, endDate }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const range = validateDateRange(startDate, endDate);
    if (!range) return null;

    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const project = await ctx.db.get(projectId);
    if (!project || project.orgId !== org._id || !project.isActive) return null;

    const rows = await ctx.db
      .query("projectDailyMetrics")
      .withIndex("by_project_date", (q) =>
        q.eq("projectId", projectId).gte("date", range.start).lte("date", range.end)
      )
      .collect();

    const summary = {
      prsOpened: 0,
      prsMerged: 0,
      prsClosed: 0,
      commits: 0,
      deployments: 0,
      totalPrCycleTimeMs: 0,
      prsWithCycleTime: 0,
      reviewsSubmitted: 0,
    };
    for (const r of rows) {
      summary.prsOpened += r.prsOpened;
      summary.prsMerged += r.prsMerged;
      summary.prsClosed += r.prsClosed;
      summary.commits += r.commits;
      summary.deployments += r.deployments;
      summary.totalPrCycleTimeMs += r.totalPrCycleTimeMs;
      summary.prsWithCycleTime += r.prsWithCycleTime;
      summary.reviewsSubmitted += r.reviewsSubmitted;
    }

    const avgCycleTimeMs =
      summary.prsWithCycleTime > 0
        ? Math.round(summary.totalPrCycleTimeMs / summary.prsWithCycleTime)
        : null;
    const closedTotal = summary.prsMerged + summary.prsClosed;
    const mergeRate = closedTotal > 0 ? summary.prsMerged / closedTotal : null;

    return {
      project: { _id: project._id, name: project.name, slug: project.slug },
      startDate: range.start,
      endDate: range.end,
      daily: rows,
      summary: {
        ...summary,
        avgPrCycleTimeMs: avgCycleTimeMs,
        mergeRate,
      },
    };
  },
});

// -----------------------------------------------------------------------------
// Org summary: aggregate metrics for org over date range, optional project filter
// -----------------------------------------------------------------------------

export const getOrgMetricsSummary = query({
  args: {
    orgSlug: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    projectIds: v.optional(v.array(v.id("projects"))),
  },
  handler: async (ctx, { orgSlug, startDate, endDate, projectIds: rawProjectIds }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const range = validateDateRange(startDate, endDate);
    if (!range) return null;

    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const projectIds =
      rawProjectIds && rawProjectIds.length > 0
        ? rawProjectIds.slice(0, MAX_PROJECTS_SUMMARY)
        : undefined;

    let projects: { _id: Id<"projects">; name: string; slug: string }[];
    if (projectIds && projectIds.length > 0) {
      const resolved = await Promise.all(projectIds.map((id) => ctx.db.get(id)));
      projects = resolved.filter(
        (p): p is NonNullable<typeof p> => p !== null && p.orgId === org._id && p.isActive
      );
    } else {
      projects = await ctx.db
        .query("projects")
        .withIndex("by_org_active", (q) => q.eq("orgId", org._id).eq("isActive", true))
        .take(MAX_PROJECTS_SUMMARY);
    }

    const byProject: Record<
      string,
      {
        prsOpened: number;
        prsMerged: number;
        prsClosed: number;
        commits: number;
        deployments: number;
        totalPrCycleTimeMs: number;
        prsWithCycleTime: number;
        reviewsSubmitted: number;
      }
    > = {};
    let totals = {
      prsOpened: 0,
      prsMerged: 0,
      prsClosed: 0,
      commits: 0,
      deployments: 0,
      totalPrCycleTimeMs: 0,
      prsWithCycleTime: 0,
      reviewsSubmitted: 0,
    };

    for (const project of projects) {
      const rows = await ctx.db
        .query("projectDailyMetrics")
        .withIndex("by_project_date", (q) =>
          q.eq("projectId", project._id).gte("date", range.start).lte("date", range.end)
        )
        .collect();

      const s = {
        prsOpened: 0,
        prsMerged: 0,
        prsClosed: 0,
        commits: 0,
        deployments: 0,
        totalPrCycleTimeMs: 0,
        prsWithCycleTime: 0,
        reviewsSubmitted: 0,
      };
      for (const r of rows) {
        s.prsOpened += r.prsOpened;
        s.prsMerged += r.prsMerged;
        s.prsClosed += r.prsClosed;
        s.commits += r.commits;
        s.deployments += r.deployments;
        s.totalPrCycleTimeMs += r.totalPrCycleTimeMs;
        s.prsWithCycleTime += r.prsWithCycleTime;
        s.reviewsSubmitted += r.reviewsSubmitted;
      }
      byProject[project._id] = s;
      totals.prsOpened += s.prsOpened;
      totals.prsMerged += s.prsMerged;
      totals.prsClosed += s.prsClosed;
      totals.commits += s.commits;
      totals.deployments += s.deployments;
      totals.totalPrCycleTimeMs += s.totalPrCycleTimeMs;
      totals.prsWithCycleTime += s.prsWithCycleTime;
      totals.reviewsSubmitted += s.reviewsSubmitted;
    }

    const avgCycleTimeMs =
      totals.prsWithCycleTime > 0
        ? Math.round(totals.totalPrCycleTimeMs / totals.prsWithCycleTime)
        : null;
    const closedTotal = totals.prsMerged + totals.prsClosed;
    const mergeRate = closedTotal > 0 ? totals.prsMerged / closedTotal : null;

    return {
      orgId: org._id,
      startDate: range.start,
      endDate: range.end,
      projects: projects.map((p) => ({ _id: p._id, name: p.name, slug: p.slug })),
      byProject,
      summary: {
        ...totals,
        avgPrCycleTimeMs: avgCycleTimeMs,
        mergeRate,
      },
    };
  },
});

// -----------------------------------------------------------------------------
// Developer breakdown: one project, date range (index: by_project_date)
// -----------------------------------------------------------------------------

export const getDeveloperBreakdown = query({
  args: {
    orgSlug: v.string(),
    projectId: v.id("projects"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { orgSlug, projectId, startDate, endDate }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const range = validateDateRange(startDate, endDate);
    if (!range) return null;

    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const project = await ctx.db.get(projectId);
    if (!project || project.orgId !== org._id || !project.isActive) return null;

    const rows = await ctx.db
      .query("developerDailyMetrics")
      .withIndex("by_project_date", (q) =>
        q.eq("projectId", projectId).gte("date", range.start).lte("date", range.end)
      )
      .collect();

    const byContributor: Record<
      string,
      { commits: number; prsOpened: number; prsMerged: number; reviewsSubmitted: number }
    > = {};
    for (const r of rows) {
      if (!byContributor[r.contributorKey]) {
        byContributor[r.contributorKey] = {
          commits: 0,
          prsOpened: 0,
          prsMerged: 0,
          reviewsSubmitted: 0,
        };
      }
      byContributor[r.contributorKey].commits += r.commits;
      byContributor[r.contributorKey].prsOpened += r.prsOpened;
      byContributor[r.contributorKey].prsMerged += r.prsMerged;
      byContributor[r.contributorKey].reviewsSubmitted += r.reviewsSubmitted;
    }

    return {
      projectId,
      startDate: range.start,
      endDate: range.end,
      byContributor: Object.entries(byContributor).map(([contributorKey, metrics]) => ({
        contributorKey,
        ...metrics,
      })),
    };
  },
});

// -----------------------------------------------------------------------------
// Org developer breakdown: multiple projects, date range
// -----------------------------------------------------------------------------

export const getOrgDeveloperBreakdown = query({
  args: {
    orgSlug: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    projectIds: v.optional(v.array(v.id("projects"))),
  },
  handler: async (ctx, { orgSlug, startDate, endDate, projectIds: rawProjectIds }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const range = validateDateRange(startDate, endDate);
    if (!range) return null;

    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const projectIds =
      rawProjectIds && rawProjectIds.length > 0
        ? rawProjectIds.slice(0, MAX_PROJECTS_SUMMARY)
        : undefined;

    let projects: { _id: Id<"projects"> }[];
    if (projectIds && projectIds.length > 0) {
      const resolved = await Promise.all(projectIds.map((id) => ctx.db.get(id)));
      projects = resolved.filter(
        (p): p is NonNullable<typeof p> => p !== null && p.orgId === org._id && p.isActive
      );
    } else {
      projects = await ctx.db
        .query("projects")
        .withIndex("by_org_active", (q) => q.eq("orgId", org._id).eq("isActive", true))
        .take(MAX_PROJECTS_SUMMARY);
    }

    const byContributor: Record<
      string,
      { commits: number; prsOpened: number; prsMerged: number; reviewsSubmitted: number }
    > = {};
    for (const project of projects) {
      const rows = await ctx.db
        .query("developerDailyMetrics")
        .withIndex("by_project_date", (q) =>
          q.eq("projectId", project._id).gte("date", range.start).lte("date", range.end)
        )
        .collect();
      for (const r of rows) {
        if (!byContributor[r.contributorKey]) {
          byContributor[r.contributorKey] = {
            commits: 0,
            prsOpened: 0,
            prsMerged: 0,
            reviewsSubmitted: 0,
          };
        }
        byContributor[r.contributorKey].commits += r.commits;
        byContributor[r.contributorKey].prsOpened += r.prsOpened;
        byContributor[r.contributorKey].prsMerged += r.prsMerged;
        byContributor[r.contributorKey].reviewsSubmitted += r.reviewsSubmitted;
      }
    }

    return {
      startDate: range.start,
      endDate: range.end,
      byContributor: Object.entries(byContributor).map(([contributorKey, metrics]) => ({
        contributorKey,
        ...metrics,
      })),
    };
  },
});

// -----------------------------------------------------------------------------
// Recent deployments: one project (index: by_project_deployed desc)
// -----------------------------------------------------------------------------

export const getRecentDeployments = query({
  args: {
    orgSlug: v.string(),
    projectId: v.id("projects"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { orgSlug, projectId, limit = 20 }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const project = await ctx.db.get(projectId);
    if (!project || project.orgId !== org._id || !project.isActive) return null;

    const take = Math.min(limit, MAX_RECENT_DEPLOYMENTS);
    const deployments = await ctx.db
      .query("deployments")
      .withIndex("by_project_deployed", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(take);

    return {
      projectId,
      deployments,
    };
  },
});

// -----------------------------------------------------------------------------
// Org recent deployments: last N across selected projects
// -----------------------------------------------------------------------------

export const getOrgRecentDeployments = query({
  args: {
    orgSlug: v.string(),
    limitPerProject: v.optional(v.number()),
    projectIds: v.optional(v.array(v.id("projects"))),
  },
  handler: async (ctx, { orgSlug, limitPerProject = 10, projectIds: rawProjectIds }) => {
    if (!isValidOrgSlug(orgSlug)) return null;
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return null;
    await requirePermission(ctx, org._id, Permission.ANALYTICS_VIEW);

    const projectIds =
      rawProjectIds && rawProjectIds.length > 0
        ? rawProjectIds.slice(0, MAX_PROJECTS_SUMMARY)
        : undefined;

    let projects: { _id: Id<"projects">; name: string; slug: string }[];
    if (projectIds && projectIds.length > 0) {
      const resolved = await Promise.all(projectIds.map((id) => ctx.db.get(id)));
      projects = resolved.filter(
        (p): p is NonNullable<typeof p> => p !== null && p.orgId === org._id && p.isActive
      );
    } else {
      projects = await ctx.db
        .query("projects")
        .withIndex("by_org_active", (q) => q.eq("orgId", org._id).eq("isActive", true))
        .take(MAX_PROJECTS_SUMMARY);
    }

    const take = Math.min(limitPerProject, 50);
    const byProject: {
      projectId: Id<"projects">;
      projectName: string;
      projectSlug: string;
      deployments: Doc<"deployments">[];
    }[] = [];

    for (const project of projects) {
      const deployments = await ctx.db
        .query("deployments")
        .withIndex("by_project_deployed", (q) => q.eq("projectId", project._id))
        .order("desc")
        .take(take);
      byProject.push({
        projectId: project._id,
        projectName: project.name,
        projectSlug: project.slug,
        deployments,
      });
    }

    return { byProject };
  },
});
