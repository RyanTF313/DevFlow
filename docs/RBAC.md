# Role-Based Access Control (RBAC)

Design for enforcing permissions in DevFlow Dashboard using Clerk organizations and Convex. Roles are stored in Convex `memberships` (synced from Clerk); authorization is enforced in Convex queries and mutations.

---

## 1. Roles

| Display name | Convex role | Hierarchy | Typical use |
|--------------|-------------|-----------|-------------|
| **Admin**    | `admin` or `owner` | Highest  | Full org control (settings, billing, delete org for owner only). |
| **Manager**  | `manager`         | Mid      | Manage projects, integrations, members; view all analytics. |
| **Member**   | `member`          | Standard | View dashboards, contribute to projects; no org/member management. |
| **Viewer**   | `viewer`          | Read-only| View-only access to dashboards and reports. |

**Hierarchy (low → high):** `viewer` < `member` < `manager` < `admin` < `owner`.

- **Owner** is a special case: same as admin plus billing/transfer/delete org. One owner per org (or you can allow multiple); often the org creator.
- **Admin** and **owner** are treated together for most permissions; only a few actions (e.g. delete org, transfer ownership) are owner-only.

---

## 2. Clerk ↔ Convex Role Mapping

Clerk Organizations support custom roles. Map them to Convex when syncing `organizationMembership` webhooks:

| Clerk org role (example) | Convex `memberships.role` |
|--------------------------|----------------------------|
| `org:admin` or Clerk’s “admin” | `admin` (or `owner` for the first/primary admin if you prefer) |
| `org:manager` (custom)   | `manager` |
| `org:member` or “member” | `member` |
| (optional) read-only    | `viewer` |

- Create a **custom role** in Clerk named e.g. “Manager” with slug `org:manager` so you can assign it in the Clerk dashboard.
- In your webhook handler, map `event.data.role` (Clerk) → Convex role and upsert `memberships.role`.
- Convex is the **source of truth** for authorization: every protected Convex function reads `memberships` and enforces the permission; the JWT is not used for role.

---

## 3. Permission Matrix

Each **resource** has **actions**. The table below gives the **minimum role** required (hierarchy: viewer < member < manager < admin < owner). “Owner-only” means only `owner` can do it.

| Resource / area      | Action              | Minimum role | Notes |
|----------------------|---------------------|--------------|--------|
| **Organization**     | View settings        | viewer       | |
|                      | Update settings     | admin        | Name, slug, image. |
|                      | Delete org / billing | owner        | Owner-only. |
| **Members**          | List members        | member       | |
|                      | Invite members      | manager      | |
|                      | Change member role  | manager      | Cannot promote to own or higher. |
|                      | Remove member       | manager      | Cannot remove owner; admin can remove non-owners. |
| **Projects**         | List / view         | viewer       | |
|                      | Create / edit / delete | manager  | |
| **Integrations**     | View                | member       | |
|                      | Connect / disconnect | manager     | |
| **Analytics / DORA** | View dashboards     | viewer       | |
| **Audit log**        | View                | manager      | |
| **Invitations**      | List / revoke       | manager      | |

**Enforcement:** In Convex, use “minimum role” checks (e.g. `requireMinOrgRole(ctx, orgId, "manager")`) or explicit role sets for non-hierarchical rules (e.g. owner-only: `requireOrgRole(ctx, orgId, ["owner"])`).

---

## 4. Where Permissions Are Enforced

- **Queries (read):** Resolve org (e.g. by slug), then `requireMembership` (any role) or `requireMinOrgRole(ctx, orgId, "viewer")` so only org members can read. For sensitive data (e.g. audit log), require a higher minimum role (e.g. manager).
- **Mutations (write):** Resolve org and resource, then call the appropriate permission check (e.g. `requirePermission(ctx, orgId, "projects:write")` or `requireMinOrgRole(ctx, orgId, "manager")`). Never rely on the client to send “allowed” flags.
- **Actions (HTTP / external):** Same as mutations: resolve identity and org from Convex (e.g. internal mutation called with orgId), then enforce role in that mutation or in the action after loading membership.

**Principle:** Every Convex function that is org-scoped must receive `orgId` (or org slug resolved to orgId) and validate membership (and role when required). There are no “public” org-scoped endpoints.

---

## 5. Implementation Pattern

1. **Resolve org:** From `orgId` arg or from `orgSlug` via `organizations.by_slug`.
2. **Resolve membership:** Use `requireMembership(ctx, orgId)` or a permission helper that does it.
3. **Check role:** Use `requireMinOrgRole(ctx, orgId, "manager")` or `requireOrgRole(ctx, orgId, ["owner"])` or a shared `requirePermission(ctx, orgId, permission)` that encodes the matrix.
4. **Then** run the business logic (read or write).

Use a single **permissions module** (`convex/lib/permissions.ts`) that defines permission names and minimum roles, and helpers like `requirePermission(ctx, orgId, "projects:write")` so the matrix lives in one place and is easy to audit.

---

## 6. Special Rules (Enforce in Code)

- **Owner-only actions:** e.g. delete org, transfer ownership → `requireOrgRole(ctx, orgId, ["owner"])`.
- **Cannot change own role:** When updating a membership, the actor’s role must be higher than the target’s; and the actor cannot promote someone to a role ≥ their own (e.g. manager cannot set role to admin).
- **Cannot remove owner:** Only owner can remove themselves (transfer first) or delete the org. Managers/admins can remove members with role below their own.
- **At least one owner:** Before demoting or removing an owner, ensure another owner exists (or block the operation).

These are implemented in the mutations that update/delete memberships and in the permissions module where needed.

---

## 7. Enforcement in Code

- **Permission constants and matrix:** `convex/lib/permissions.ts` defines `Permission.*` and `requirePermission(ctx, orgId, permission)`. Owner-only permissions (e.g. `ORG_DELETE`) use an exact-role check.
- **Example queries/mutations:**
  - `convex/organizations.ts`: `getBySlug` (ORG_VIEW_SETTINGS), `updateSettings` (ORG_UPDATE_SETTINGS), `remove` (ORG_DELETE), `listMyOrgs` (no org scope).
  - `convex/projects.ts`: `listByOrg` / `getByOrgAndSlug` (PROJECTS_VIEW), `create` / `update` / `remove` (PROJECTS_WRITE).

For any new org-scoped function, pass `orgId` (or resolve from `orgSlug`), then call `requirePermission(ctx, orgId, Permission.X)` before doing work. For optional UI (e.g. “Show Settings tab only if admin”), use `getMembershipIfAllowed(ctx, orgId, Permission.ORG_UPDATE_SETTINGS)` and branch on null.

---

## 8. Summary

| Concern | Where it lives | How it's enforced |
|---------|----------------|-------------------|
| Role list | Convex schema `memberships.role` | Validator + permissions module |
| Role sync | Clerk webhooks → Convex | Map Clerk role → Convex role on upsert |
| Permission matrix | `convex/lib/permissions.ts` + this doc | requirePermission / requireMinOrgRole in each function |
| Read access | Queries | requireMembership or requireMinOrgRole(..., "viewer") |
| Write access | Mutations | requirePermission or requireMinOrgRole at required level |
| Owner-only | Mutations | requireOrgRole(ctx, orgId, ["owner"]) |

This keeps RBAC consistent, auditable, and enforced in one place (Convex) while using Clerk for identity and org membership sync.
