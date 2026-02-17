# Clerk ↔ Convex Authentication (Multi-Tenant)

Design for integrating Clerk authentication with Convex in DevFlow Dashboard: user/org syncing, membership mapping, and secure org-scoped data access.

---

## 1. High-Level Flow

```
┌─────────────┐     JWT (sub = Clerk user id)      ┌─────────────┐
│   Clerk     │ ──────────────────────────────────►│   Convex    │
│   (Auth)    │     ConvexProviderWithClerk         │   (API)     │
└─────────────┘     passes token on every request  └─────────────┘
       │                                                      │
       │ Webhooks (user.*, organization.*,                     │
       │           organizationMembership.*)                   │
       └──────────────────────────────────────────────────────┘
                        syncs users, orgs, memberships
```

- **Clerk** is the identity provider: sign-in, MFA, session, org switcher UI.
- **Convex** is the system of record for app data and **authorization**: who can see which org’s data is determined by Convex `memberships`, not by the JWT alone.
- The **JWT** gives a stable user identity (`sub` = Clerk user ID). It is **not** used to assert org membership or role; that is always resolved in Convex.

---

## 2. Convex Auth Configuration

### 2.1 Clerk JWT Template

1. In Clerk Dashboard → **JWT Templates** → create a template from the **Convex** preset.
2. **Name must be exactly** `convex` (required by Convex).
3. Do not rename it. Copy the **Issuer URL** (Clerk Frontend API URL).

### 2.2 Convex `auth.config.ts`

Already present in `convex/auth.config.ts`:

- `domain`: set via env `CLERK_JWT_ISSUER_DOMAIN` (Convex Dashboard → Settings → Environment Variables).
- `applicationID`: `"convex"` so Clerk issues tokens for this audience.

Use different Clerk instances per Convex deployment (e.g. dev vs prod): set `CLERK_JWT_ISSUER_DOMAIN` per deployment in the Convex Dashboard.

### 2.3 Frontend (Next.js)

- **Order:** `ClerkProvider` wraps `ConvexClientProvider`; inside it, use `ConvexProviderWithClerk` with Clerk’s `useAuth()` so Convex gets the token.
- Use **Convex** auth state for “can I call the backend?”: `useConvexAuth()`, `<Authenticated>`, `<Unauthenticated>`.
- Use **Clerk** for UI (avatar, org switcher, sign out): `useUser()`, `useOrganization()`, `<OrganizationSwitcher>`.

Example wrapper (client component):

```tsx
'use client';

import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { useAuth } from '@clerk/nextjs';

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

export default function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
```

Root layout: `ClerkProvider` → `ConvexClientProvider` → app content.

---

## 3. Identity in Convex

### 3.1 What Convex Sees

- `ctx.auth.getUserIdentity()` returns a **UserIdentity** (or `null` if unauthenticated).
- **Guaranteed:** `tokenIdentifier` (unique, `iss|sub`) and `issuer`.
- **From Clerk JWT:** `subject` = Clerk user ID (`user_xxx`). Use this to map to Convex `users` table.
- Optional OIDC fields: `name`, `email`, `pictureUrl`, etc., if Clerk includes them in the Convex template.

We use **`identity.subject`** as the Clerk user ID and look up Convex users with the `by_clerk_user_id` index. Storing `clerkUserId` in the schema matches this.

### 3.2 Do Not Trust Client for Org

- Do **not** rely on JWT custom claims for org or role for authorization. JWTs can be replayed; org context can be stale or manipulated.
- **Always** pass `orgId` (or org slug resolved to `orgId`) as an argument to Convex and **validate membership** in the function. Convex is the source of truth for “user U is in org O with role R.”

Optional: add a claim like `org_id` in the Clerk Convex JWT as a **hint** for UX (e.g. default org). Still enforce access in Convex by checking membership.

---

## 4. User Syncing

Two approaches; recommend **webhooks** for production, with **lazy sync** as fallback.

### 4.1 Webhook (Recommended)

- **Endpoint:** Convex HTTP action (e.g. `POST /clerk-webhook`).
- **Events:** `user.created`, `user.updated`, `user.deleted`.
- **Validation:** Verify payload with Clerk signing secret (e.g. Svix); reject invalid requests.
- **Idempotency:** On create/update, upsert Convex `users` by `clerkUserId` (from webhook `data.id`). On delete, remove or soft-delete the user and clean up memberships (or handle in membership webhook).

Ensures Convex has users even if they never hit the app (e.g. invited members). Keeps profile in sync when name/email change in Clerk.

### 4.2 Lazy Sync (Fallback)

- When a Convex function needs the current user, call a helper that:
  - Gets `identity` from `ctx.auth.getUserIdentity()`.
  - Looks up user by `identity.subject` in `users` (by_clerk_user_id).
  - If missing, **create** the user from identity (and optionally from Clerk API in an action) and return it.
- Use in dev or as backup if webhooks are delayed; prefer webhooks so all members exist before they’re added to orgs.

---

## 5. Organization & Membership Syncing

### 5.1 Organizations

- **Webhook events:** `organization.created`, `organization.updated`, `organization.deleted`.
- **Upsert** Convex `organizations` by `clerkOrgId` (webhook `data.id`). Store name, slug, image_url.
- On delete, either delete the org (and cascade memberships/projects per your policy) or soft-delete.

### 5.2 Memberships

- **Webhook events:** `organizationMembership.created`, `organizationMembership.updated`, `organizationMembership.deleted`.
- Payload contains org id, user id, and role. Map Clerk role to your RBAC roles (e.g. `admin` → `admin`, `org:member` → `member`). Create a custom role set in Clerk if you want owner/admin/member/viewer.
- **Upsert** Convex `memberships` by (orgId, userId): look up Convex `orgId` by `clerkOrgId`, Convex `userId` by `clerkUserId`; insert or patch membership with role and optional `clerkMembershipId`.
- On delete, remove the membership row.

**Order:** Ensure users and organizations exist before processing membership events (e.g. create users/orgs on first reference if webhook ordering is inconsistent).

### 5.3 Role Mapping

- Clerk org roles (e.g. “admin”, “member”) can map 1:1 to Convex `memberships.role` (owner, admin, member, viewer).
- If Clerk does not have “viewer”, use public metadata or a second role and map to `viewer`. Convex enforces what each role can do; Clerk only needs to send a role string you can map.

---

## 6. Secure Data Access Patterns

### 6.1 Resolve Current User (Convex)

- In every protected query/mutation/action:
  1. `const identity = await ctx.auth.getUserIdentity();`
  2. If `!identity` → return error or `null` (unauthenticated).
  3. Look up Convex user: `users.withIndex("by_clerk_user_id", q => q.eq("clerkUserId", identity.subject)).unique()`.
  4. If no user and you don’t lazy-sync → “User not found” / 401.

Use a shared helper (e.g. `getConvexUserOrThrow(ctx)`) so every function does this consistently.

### 6.2 Org-Scoped Access (Tenant Isolation)

- **Always** require an org context for org-scoped data: pass `orgId` (or `orgSlug` and resolve to `orgId`) as an argument.
- **Validate membership:** Load membership with `memberships.withIndex("by_org_user", q => q.eq("orgId", orgId).eq("userId", userId)).unique()`.
- If no membership → 403 Forbidden (user is not in this org).
- If membership exists → use `membership.role` for RBAC.

This guarantees **tenant isolation**: a user can only access data for orgs they belong to, and only with the role stored in Convex.

### 6.3 RBAC (Role-Based Checks)

- After resolving membership, enforce role:
  - **Viewer:** read-only (queries only; mutations that change data → 403).
  - **Member:** read + limited write (e.g. create comments, not delete project).
  - **Admin:** manage projects, integrations, members (no billing/transfer).
  - **Owner:** full org control including billing and transfer.

Implement helpers like `requireOrgRole(ctx, orgId, ["admin", "owner"])` that get current user, get membership, and throw if role not in the allowed list. Use in mutations that change org/project/integration settings.

### 6.4 Passing Org Context from Frontend

- **URL:** Use org slug in path (e.g. `/dashboard/[orgSlug]/...`). Resolve slug to `orgId` in Convex (e.g. `organizations.withIndex("by_slug", ...).unique()`), then validate membership for that `orgId`.
- **Argument:** Queries/mutations take `orgId` or `orgSlug`; server resolves and validates. Never trust “current org” from the client for authorization—only as input to be validated.

---

## 7. Summary Table

| Concern              | Where it lives        | How Convex uses it |
|----------------------|------------------------|--------------------|
| Who is the user?     | JWT `sub` (Clerk user id) | Look up `users` by `clerkUserId` |
| Is request authenticated? | `ctx.auth.getUserIdentity()` | Non-null ⇒ authenticated |
| Which org?           | Argument (orgId or orgSlug) | Resolve org; validate membership |
| Can user access org? | Convex `memberships`   | `by_org_user` lookup |
| What can user do?    | Convex `memberships.role` | RBAC helpers (requireOrgRole) |
| User/org/membership data | Clerk webhooks → Convex | Upsert users, organizations, memberships |

---

## 8. Security Checklist

- [ ] Clerk webhook payloads verified with signing secret before processing.
- [ ] Convex env `CLERK_JWT_ISSUER_DOMAIN` set per deployment (dev/staging/prod).
- [ ] No authorization decision based only on JWT claims (org/role); always validate membership in Convex.
- [ ] All org-scoped mutations take `orgId`/`orgSlug` and call a membership (and optionally role) check.
- [ ] Audit log writes include `actorId` (Convex user id) and `orgId` for sensitive actions.
- [ ] Lazy user creation (if used) only from trusted `ctx.auth` identity, not from client-supplied profile.

This keeps Clerk as the authentication layer and Convex as the authorization and data layer for a production-ready multi-tenant setup.

---

## 9. Code Examples

### 9.1 Auth helpers (`convex/lib/auth.ts`)

- **`getCurrentUser(ctx)`** — Returns Convex user or `null`. Use when optional auth.
- **`getConvexUserOrThrow(ctx)`** — Returns user or throws. Use in protected functions.
- **`getMembership(ctx, orgId)`** — Returns membership or `null`.
- **`requireMembership(ctx, orgId)`** — Returns membership or throws (403).
- **`requireOrgRole(ctx, orgId, ["admin", "owner"])`** — Membership with one of the roles or throws.
- **`requireMinOrgRole(ctx, orgId, "member")`** — Membership with at least the given role (by hierarchy) or throws.

### 9.2 Protected query (org-scoped list)

```ts
// convex/projects.ts
import { query } from "./_generated/server";
import { v } from "convex/values";
import { requireMembership } from "./lib/auth";

export const listByOrg = query({
  args: { orgSlug: v.string() },
  handler: async (ctx, { orgSlug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
      .unique();
    if (!org) return [];
    await requireMembership(ctx, org._id); // 403 if not member
    return ctx.db
      .query("projects")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
  },
});
```

### 9.3 Protected mutation (RBAC)

```ts
// convex/projects.ts
import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireMinOrgRole } from "./lib/auth";

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    slug: v.string(),
    externalId: v.string(),
    integrationId: v.id("integrations"),
  },
  handler: async (ctx, args) => {
    await requireMinOrgRole(ctx, args.orgId, "member"); // at least member to create
    // ... validate integration belongs to org, slug unique, then insert
  },
});
```

### 9.4 Frontend: passing org context

- Use **org slug from URL** (e.g. `/[orgSlug]/dashboard`) and pass `orgSlug` to queries/mutations.
- Or use **active org** from Clerk `useOrganization()` and pass `org.id` (Clerk ID); then in Convex resolve Clerk org ID to Convex `orgId` via `organizations.by_clerk_org_id` and validate membership. Prefer **slug** so Convex resolves org and checks membership in one place.
- Example: `useQuery(api.projects.listByOrg, { orgSlug: org?.slug ?? "" })` — only run when `org` is set to avoid unnecessary 403s.
