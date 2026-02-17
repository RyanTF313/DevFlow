import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// -----------------------------------------------------------------------------
// Role and enum validators (reusable, single source of truth)
// -----------------------------------------------------------------------------

export const membershipRoleValidator = v.union(
  v.literal("owner"),
  v.literal("admin"),
  v.literal("manager"),
  v.literal("member"),
  v.literal("viewer")
);

export const integrationProviderValidator = v.union(
  v.literal("github"),
  v.literal("gitlab")
);

export const integrationStatusValidator = v.union(
  v.literal("active"),
  v.literal("expired"),
  v.literal("revoked"),
  v.literal("pending")
);

export const auditActionValidator = v.union(
  v.literal("member.invited"),
  v.literal("member.removed"),
  v.literal("member.role_changed"),
  v.literal("project.created"),
  v.literal("project.updated"),
  v.literal("project.deleted"),
  v.literal("integration.connected"),
  v.literal("integration.disconnected"),
  v.literal("integration.token_refreshed"),
  v.literal("org.settings_updated"),
  v.literal("org.deleted")
);

// -----------------------------------------------------------------------------
// Schema
// -----------------------------------------------------------------------------

export default defineSchema({
  // ---------- Organizations (tenants) ----------
  // Synced from Clerk organizations; source of truth for billing and tenant isolation.
  organizations: defineTable({
    clerkOrgId: v.string(),
    name: v.string(),
    slug: v.string(),
    imageUrl: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerk_org_id", ["clerkOrgId"])
    .index("by_slug", ["slug"]),

  // ---------- Users ----------
  // Synced from Clerk; one row per user across all orgs.
  users: defineTable({
    clerkUserId: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_clerk_user_id", ["clerkUserId"]),

  // ---------- Memberships (user ↔ org with role) ----------
  // RBAC: owner > admin > member > viewer. One membership per (org, user).
  memberships: defineTable({
    orgId: v.id("organizations"),
    userId: v.id("users"),
    role: membershipRoleValidator,
    clerkMembershipId: v.optional(v.string()), // optional sync with Clerk
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_user", ["userId"])
    .index("by_org_user", ["orgId", "userId"]),

  // ---------- Pending GitHub installs (state for OAuth callback) ----------
  pendingGitHubInstalls: defineTable({
    id: v.string(),
    orgId: v.id("organizations"),
    userId: v.id("users"),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_state_id", ["id"])
    .index("by_expires", ["expiresAt"])
    .index("by_org", ["orgId"]),

  // ---------- Integrations (OAuth / provider connections per org) ----------
  integrations: defineTable({
    orgId: v.id("organizations"),
    provider: integrationProviderValidator,
    providerInstallationId: v.string(), // GitHub: installation_id; GitLab: group/user id
    status: integrationStatusValidator,
    // Metadata from provider (name, avatar); no secrets here.
    providerOrgName: v.optional(v.string()),
    providerOrgAvatarUrl: v.optional(v.string()),
    // Token reference: store encrypted in Convex secret or external vault; here we only track state.
    tokenExpiresAt: v.optional(v.number()),
    lastSyncedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_provider", ["orgId", "provider"])
    .index("by_provider_installation", ["provider", "providerInstallationId"]),

  // ---------- Projects (tracked repos per org) ----------
  // One project = one repo (or GitLab project) linked to an integration.
  projects: defineTable({
    orgId: v.id("organizations"),
    integrationId: v.id("integrations"),
    name: v.string(),
    slug: v.string(), // unique per org, URL-safe
    externalId: v.string(), // e.g. "owner/repo" (GitHub) or GitLab project path
    defaultBranch: v.optional(v.string()),
    isActive: v.boolean(),
    settings: v.optional(
      v.object({
        branches: v.optional(v.array(v.string())), // include only these branches
        excludeBranches: v.optional(v.array(v.string())),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_slug", ["orgId", "slug"])
    .index("by_integration", ["integrationId"])
    .index("by_integration_external_id", ["integrationId", "externalId"])
    .index("by_org_active", ["orgId", "isActive"]),

  // ---------- Invitations (pending org invites) ----------
  // Optional: invite by email before user exists; idempotent by (orgId, email).
  invitations: defineTable({
    orgId: v.id("organizations"),
    email: v.string(),
    role: membershipRoleValidator,
    invitedByUserId: v.id("users"),
    token: v.string(), // secure random; single-use
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_token", ["token"])
    .index("by_org_email", ["orgId", "email"]),

  // ---------- GitHub webhook ingestion pipeline ----------
  githubWebhookDeliveries: defineTable({
    deliveryId: v.string(),
    installationId: v.string(),
    eventType: v.string(),
    rawBody: v.string(),
    signature: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("processed"),
      v.literal("failed")
    ),
    errorMessage: v.optional(v.string()),
    attemptedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_delivery_id", ["deliveryId"])
    .index("by_status", ["status"])
    .index("by_created", ["createdAt"]),

  repoEvents: defineTable({
    orgId: v.id("organizations"),
    integrationId: v.id("integrations"),
    projectId: v.optional(v.id("projects")),
    deliveryId: v.string(),
    eventType: v.string(),
    externalEventId: v.optional(v.string()),
    repoFullName: v.optional(v.string()),
    payload: v.string(),
    createdAt: v.number(),
    // 0 = not yet aggregated; non-zero = timestamp when aggregated (for index efficiency)
    aggregatedAt: v.optional(v.number()),
  })
    .index("by_delivery_id", ["deliveryId"])
    .index("by_org_created", ["orgId", "createdAt"])
    .index("by_integration_created", ["integrationId", "createdAt"])
    .index("by_project_created", ["projectId", "createdAt"])
    .index("by_project_aggregated", ["projectId", "aggregatedAt"])
    .index("by_aggregated_created", ["aggregatedAt", "createdAt"])
    .index("by_created", ["createdAt"]),

  // ---------- Analytics aggregations (from repoEvents) ----------
  projectDailyMetrics: defineTable({
    projectId: v.id("projects"),
    date: v.string(),
    prsOpened: v.number(),
    prsMerged: v.number(),
    prsClosed: v.number(),
    commits: v.number(),
    deployments: v.number(),
    totalPrCycleTimeMs: v.number(),
    prsWithCycleTime: v.number(),
    reviewsSubmitted: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project_date", ["projectId", "date"]),

  // One row per deployment event; for "last N deployments" and lead-time calculations.
  deployments: defineTable({
    projectId: v.id("projects"),
    deployedAt: v.number(),
    ref: v.string(),
    commitSha: v.optional(v.string()),
    source: v.union(
      v.literal("push"),
      v.literal("workflow_run"),
      v.literal("deployment_status")
    ),
  })
    .index("by_project_deployed", ["projectId", "deployedAt"]),

  // Per-contributor, per-project, per-day; contributorKey e.g. "github:login".
  developerDailyMetrics: defineTable({
    projectId: v.id("projects"),
    date: v.string(),
    contributorKey: v.string(),
    commits: v.number(),
    prsOpened: v.number(),
    prsMerged: v.number(),
    reviewsSubmitted: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project_date", ["projectId", "date"])
    .index("by_project_contributor_date", ["projectId", "contributorKey", "date"]),

  // ---------- Audit log (SOC2 / compliance) ----------
  // Append-only; who did what, when, in which org. Query by org + time range.
  auditLogs: defineTable({
    orgId: v.id("organizations"),
    actorId: v.id("users"),
    action: auditActionValidator,
    resourceType: v.string(), // "membership" | "project" | "integration" | "organization"
    resourceId: v.optional(v.string()), // target id (e.g. projectId) for traceability
    metadata: v.optional(v.record(v.string(), v.any())), // action-specific details
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_creation_time", ["orgId", "createdAt"])
    .index("by_actor", ["actorId", "createdAt"]),
});
