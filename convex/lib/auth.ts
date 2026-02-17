import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { ForbiddenError, UnauthorizedError } from "./errors";

// Re-export for callers that need the role type (e.g. RBAC checks).
export type MembershipRole = Doc<"memberships">["role"];

const ROLES_ORDER: MembershipRole[] = ["viewer", "member", "manager", "admin", "owner"];

function roleHierarchy(role: MembershipRole): number {
  const i = ROLES_ORDER.indexOf(role);
  return i === -1 ? 0 : i;
}

/**
 * Context that has at least db (read) and auth. Works for both queries and mutations.
 */
type CtxWithAuth = QueryCtx | MutationCtx;

/**
 * Returns the Convex user document for the current JWT identity (by Clerk user id).
 * Returns null if unauthenticated or user not yet synced to Convex.
 */
export async function getCurrentUser(
  ctx: CtxWithAuth
): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;
  return ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();
}

/**
 * Returns the current Convex user or throws. Use in mutations/queries that require
 * an authenticated, synced user.
 */
export async function getConvexUserOrThrow(ctx: CtxWithAuth): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (user === null) {
    throw UnauthorizedError("Authentication required. Sign in or ensure your account is synced.");
  }
  return user;
}

/**
 * Returns the membership for the current user in the given org, or null if
 * not a member or unauthenticated.
 */
export async function getMembership(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">
): Promise<Doc<"memberships"> | null> {
  const user = await getCurrentUser(ctx);
  if (user === null) return null;
  return ctx.db
    .query("memberships")
    .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", user._id))
    .unique();
}

/**
 * Ensures the current user is a member of the org; returns the membership.
 * Throws if unauthenticated, user not synced, or not a member.
 */
export async function requireMembership(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">
): Promise<Doc<"memberships">> {
  const membership = await getMembership(ctx, orgId);
  if (membership === null) {
    throw ForbiddenError();
  }
  return membership;
}

/**
 * Ensures the current user is a member of the org with one of the allowed roles.
 * Returns the membership. Throws if unauthenticated, not a member, or role insufficient.
 *
 * Example: requireOrgRole(ctx, orgId, ["admin", "owner"]) for org settings.
 */
export async function requireOrgRole(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">,
  allowedRoles: MembershipRole[]
): Promise<Doc<"memberships">> {
  const membership = await requireMembership(ctx, orgId);
  if (!allowedRoles.includes(membership.role)) {
    throw ForbiddenError();
  }
  return membership;
}

/**
 * Returns true if the current user has at least the given role in the org
 * (by our hierarchy: viewer < member < manager < admin < owner).
 */
export function hasAtLeastRole(
  membership: Doc<"memberships">,
  minimumRole: MembershipRole
): boolean {
  return roleHierarchy(membership.role) >= roleHierarchy(minimumRole);
}

/**
 * Ensures the current user has at least the given role in the org.
 * Returns the membership. Use when you need a minimum role level (e.g. "member" for write).
 */
export async function requireMinOrgRole(
  ctx: CtxWithAuth,
  orgId: Id<"organizations">,
  minimumRole: MembershipRole
): Promise<Doc<"memberships">> {
  const membership = await requireMembership(ctx, orgId);
  if (!hasAtLeastRole(membership, minimumRole)) {
    throw ForbiddenError();
  }
  return membership;
}
