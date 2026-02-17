import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { MembershipRole } from "./auth";
import {
  getMembership,
  requireMembership,
  requireOrgRole,
  requireMinOrgRole,
  hasAtLeastRole,
} from "./auth";

/**
 * Permission identifiers. Use these when enforcing access so the permission
 * matrix stays in one place. See docs/RBAC.md for the full matrix.
 */
export const Permission = {
  // Organization
  ORG_VIEW_SETTINGS: "org:view_settings",
  ORG_UPDATE_SETTINGS: "org:update_settings",
  ORG_DELETE: "org:delete",

  // Members
  MEMBERS_LIST: "members:list",
  MEMBERS_INVITE: "members:invite",
  MEMBERS_CHANGE_ROLE: "members:change_role",
  MEMBERS_REMOVE: "members:remove",

  // Projects
  PROJECTS_VIEW: "projects:view",
  PROJECTS_WRITE: "projects:write",

  // Integrations
  INTEGRATIONS_VIEW: "integrations:view",
  INTEGRATIONS_CONNECT: "integrations:connect",

  // Analytics (dashboards, DORA, etc.)
  ANALYTICS_VIEW: "analytics:view",

  // Audit
  AUDIT_VIEW: "audit:view",

  // Invitations
  INVITATIONS_MANAGE: "invitations:manage",
} as const;

export type PermissionId = (typeof Permission)[keyof typeof Permission];

/** Minimum role required for each permission (hierarchy: viewer < member < manager < admin < owner). */
const MIN_ROLE: Record<PermissionId, MembershipRole> = {
  [Permission.ORG_VIEW_SETTINGS]: "viewer",
  [Permission.ORG_UPDATE_SETTINGS]: "admin",
  [Permission.ORG_DELETE]: "owner", // owner-only; handled below

  [Permission.MEMBERS_LIST]: "member",
  [Permission.MEMBERS_INVITE]: "manager",
  [Permission.MEMBERS_CHANGE_ROLE]: "manager",
  [Permission.MEMBERS_REMOVE]: "manager",

  [Permission.PROJECTS_VIEW]: "viewer",
  [Permission.PROJECTS_WRITE]: "manager",

  [Permission.INTEGRATIONS_VIEW]: "member",
  [Permission.INTEGRATIONS_CONNECT]: "manager",

  [Permission.ANALYTICS_VIEW]: "viewer",

  [Permission.AUDIT_VIEW]: "manager",

  [Permission.INVITATIONS_MANAGE]: "manager",
};

/** Permissions that require an exact role (e.g. owner-only), not just minimum. */
const EXACT_ROLE: Partial<Record<PermissionId, MembershipRole[]>> = {
  [Permission.ORG_DELETE]: ["owner"],
};

type CtxWithAuth = QueryCtx | MutationCtx;

/**
 * Returns true if the membership has the given permission.
 * Use when you already have the membership (e.g. after requireMembership).
 */
export function can(
  membership: Doc<"memberships">,
  permission: PermissionId
): boolean {
  const exact = EXACT_ROLE[permission];
  if (exact) {
    return exact.includes(membership.role);
  }
  const minRole = MIN_ROLE[permission];
  return hasAtLeastRole(membership, minRole);
}

/**
 * Ensures the current user has the given permission in the org.
 * Returns the membership. Throws if unauthenticated, not a member, or permission denied.
 *
 * Use in queries and mutations for consistent RBAC:
 *
 *   await requirePermission(ctx, orgId, Permission.PROJECTS_WRITE);
 */
export async function requirePermission(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">,
  permission: PermissionId
): Promise<Doc<"memberships">> {
  const exact = EXACT_ROLE[permission];
  if (exact) {
    return requireOrgRole(ctx, orgId, exact);
  }
  const minRole = MIN_ROLE[permission];
  return requireMinOrgRole(ctx, orgId, minRole);
}

/**
 * Optional permission check: returns the membership if the user has the permission,
 * otherwise null. Use when access is optional (e.g. show "Settings" only if allowed).
 */
export async function getMembershipIfAllowed(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">,
  permission: PermissionId
): Promise<Doc<"memberships"> | null> {
  const membership = await getMembership(ctx, orgId);
  if (!membership) return null;
  return can(membership, permission) ? membership : null;
}
