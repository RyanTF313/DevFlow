# DevFlow Dashboard — Convex Data Model

Production-oriented data model for multi-tenant SaaS: organizations, users, memberships, projects, integrations, invitations, analytics (PR metrics, deployments, developer activity), and audit logs. Designed for scale (thousands of teams, millions of events), RBAC, and SOC2-friendly auditability.

---

## 1. Table Overview

| Table           | Purpose |
|----------------|---------|
| `organizations`| Tenant; synced from Clerk orgs. Billing and isolation boundary. |
| `users`        | Global user identity; synced from Clerk. |
| `memberships`  | User ↔ org with role (RBAC). One row per (org, user). |
| `integrations` | OAuth connection per org (GitHub/GitLab). Token lifecycle and metadata. |
| `projects`     | Tracked repo per org; linked to one integration. |
| `invitations`  | Pending org invite by email; single-use token. |
| `repoEvents`   | Raw webhook events; source for analytics aggregation. |
| `projectDailyMetrics` | Project-level PR/deploy/commit/review metrics per day. |
| `deployments`  | One row per deployment (for “last N” and lead time). |
| `developerDailyMetrics` | Per-contributor, per-project, per-day velocity. |
| `auditLogs`    | Append-only audit trail per org (who, what, when). |

**Analytics tables:** See [ANALYTICS_DATA_MODEL.md](./ANALYTICS_DATA_MODEL.md) for PR metrics, deployments, developer activity, indexes, and access patterns.

---

## 2. Indexing Strategy & Access Patterns

Indexes are chosen so that **every read path uses an index** (no full table scans on hot paths). Convex adds `_creationTime` as the final sort key on every index.

### 2.1 Organizations

| Index               | Fields           | Access pattern |
|---------------------|------------------|----------------|
| `by_clerk_org_id`   | `clerkOrgId`     | Lookup org by Clerk ID (webhooks, post-login sync). |
| `by_slug`           | `slug`           | Lookup by URL slug (e.g. `/org/acme`). |

**Queries:**

- After Clerk webhook or login: `query("organizations").withIndex("by_clerk_org_id", q => q.eq("clerkOrgId", clerkOrgId)).unique()`.
- Resolve org from URL: `query("organizations").withIndex("by_slug", q => q.eq("slug", slug)).unique()`.

---

### 2.2 Users

| Index               | Fields        | Access pattern |
|---------------------|---------------|----------------|
| `by_clerk_user_id`  | `clerkUserId` | Lookup user by Clerk ID (auth, webhooks). |

**Queries:**

- Resolve current user: `query("users").withIndex("by_clerk_user_id", q => q.eq("clerkUserId", clerkUserId)).unique()`.

---

### 2.3 Memberships

| Index         | Fields       | Access pattern |
|---------------|--------------|----------------|
| `by_org`      | `orgId`      | List all members in an org (with optional `.filter` by role). |
| `by_user`     | `userId`     | List all orgs for a user (dashboard switcher). |
| `by_org_user` | `orgId`, `userId` | Get membership for (org, user): authz and “current role”. |

**Queries:**

- “My orgs”: `query("memberships").withIndex("by_user", q => q.eq("userId", userId)).collect()`.
- “Members of this org”: `query("memberships").withIndex("by_org", q => q.eq("orgId", orgId)).collect()`.
- “Can this user access this org?”: `query("memberships").withIndex("by_org_user", q => q.eq("orgId", orgId).eq("userId", userId)).unique()`.

**RBAC:** Enforce in Convex mutations/queries by loading membership via `by_org_user` and comparing `role` (e.g. only `owner`/`admin` can change org settings or delete project).

---

### 2.4 Integrations

| Index                   | Fields                      | Access pattern |
|-------------------------|-----------------------------|----------------|
| `by_org`                | `orgId`                     | List all integrations for an org. |
| `by_org_provider`       | `orgId`, `provider`         | Single integration per provider per org (if 1 GitHub + 1 GitLab per org). |
| `by_provider_installation` | `provider`, `providerInstallationId` | Incoming webhooks: resolve org from GitHub installation_id / GitLab group. |

**Queries:**

- “Integrations for this org”: `query("integrations").withIndex("by_org", q => q.eq("orgId", orgId)).collect()`.
- “Our GitHub integration”: `query("integrations").withIndex("by_org_provider", q => q.eq("orgId", orgId).eq("provider", "github")).first()`.
- Webhook handler: `query("integrations").withIndex("by_provider_installation", q => q.eq("provider", "github").eq("providerInstallationId", installationId)).unique()`.

**Note:** If you later support multiple GitHub orgs per Convex org, keep `by_org` and add a composite like `by_org_provider_installation` and use `by_provider_installation` for webhook routing.

---

### 2.5 Projects

| Index             | Fields              | Access pattern |
|-------------------|---------------------|----------------|
| `by_org`          | `orgId`             | List all projects in an org. |
| `by_org_slug`     | `orgId`, `slug`     | Get project by org + slug (URLs, uniqueness). |
| `by_integration`  | `integrationId`     | List projects for an integration (sync jobs, event routing). |
| `by_org_active`   | `orgId`, `isActive` | List only active projects (dashboards, analytics). |

**Queries:**

- “Projects in this org”: `query("projects").withIndex("by_org", q => q.eq("orgId", orgId)).collect()`.
- “Project page by slug”: `query("projects").withIndex("by_org_slug", q => q.eq("orgId", orgId).eq("slug", slug)).unique()`.
- “Active projects for dashboard”: `query("projects").withIndex("by_org_active", q => q.eq("orgId", orgId).eq("isActive", true)).collect()`.
- “Projects under this integration” (e.g. for webhook): `query("projects").withIndex("by_integration", q => q.eq("integrationId", integrationId)).collect()`.

**Uniqueness:** Enforce “slug unique per org” in the mutation that creates/updates projects (check `by_org_slug` before insert).

---

### 2.6 Invitations

| Index           | Fields     | Access pattern |
|-----------------|------------|----------------|
| `by_org`        | `orgId`    | List pending invites for an org. |
| `by_token`      | `token`    | Accept invite (lookup by token, check `expiresAt`). |
| `by_org_email`  | `orgId`, `email` | Idempotent invite: one pending invite per (org, email). |

**Queries:**

- “Pending invites”: `query("invitations").withIndex("by_org", q => q.eq("orgId", orgId)).filter(q => q.eq(q.field("acceptedAt"), undefined)).collect()` (or add a status field and index it if scale demands).
- “Accept invite”: `query("invitations").withIndex("by_token", q => q.eq("token", token)).unique()`.

---

### 2.7 Audit Logs

| Index                   | Fields           | Access pattern |
|-------------------------|------------------|----------------|
| `by_org`                | `orgId`          | All events for an org (coarse). |
| `by_org_creation_time`  | `orgId`, `createdAt` | Time-bounded audit (SOC2: “last 90 days”). |
| `by_actor`              | `actorId`, `createdAt` | “What did this user do?” (cross-org). |

**Queries:**

- “Recent audit for org”: `query("auditLogs").withIndex("by_org_creation_time", q => q.eq("orgId", orgId).gte("createdAt", since).lte("createdAt", until)).collect()`.
- “Activity by user”: `query("auditLogs").withIndex("by_actor", q => q.eq("actorId", userId).gte("createdAt", since)).take(100)`.

**Scale:** For millions of events, prefer time-bounded queries and pagination; consider archiving old audit logs to cold storage and keeping only recent data in Convex if retention policy requires it.

---

## 3. Design Decisions & Tradeoffs

### 3.1 Clerk as source of truth for identity and orgs

- **Decision:** Store `clerkOrgId` and `clerkUserId`; sync orgs and users from Clerk webhooks (or on first access).
- **Tradeoff:** Duplication between Clerk and Convex, but Convex holds all app state (memberships, projects, integrations) and stays the system of record for authorization and analytics. Clerk handles SSO, MFA, and org management UI.
- **RBAC:** Implement in Convex (memberships.role). Optionally mirror Clerk org roles for consistency; at minimum, sync membership existence and let Convex own the role used for app logic.

### 3.2 Tokens not stored in schema

- **Decision:** Integration table has no `accessToken` field; use Convex secrets (e.g. per-integration encryption keys) or an external vault (e.g. HashiCorp Vault) to store OAuth tokens. Schema only has `tokenExpiresAt`, `status`, `lastSyncedAt`.
- **Tradeoff:** Slightly more moving parts, but avoids storing raw tokens in the database and keeps the schema SOC2-friendly. Use Convex actions to call GitHub/GitLab APIs with tokens fetched from env/vault.

### 3.3 Custom timestamps (`createdAt` / `updatedAt`)

- **Decision:** Explicit `createdAt` and `updatedAt` (number, ms) on all mutable tables.
- **Tradeoff:** Redundant with Convex’s `_creationTime`, but gives consistent “event time” for audit logs and “last updated” semantics across the app. Mutations must set `updatedAt` on every update.

### 3.4 Single membership per (org, user)

- **Decision:** One row per (org, user) with one role. No multi-role per resource.
- **Tradeoff:** Simple model; “owner” is the highest privilege. If you need resource-level roles later (e.g. “viewer on project A, admin on project B”), add a separate `project_members` or `project_roles` table and keep `memberships` for org-level access.

### 3.5 Projects reference one integration

- **Decision:** Each project has a single `integrationId`. One repo = one project.
- **Tradeoff:** Clear ownership of which OAuth connection owns the repo. Multiple repos under one GitHub org = one integration, many projects. Fits “one GitHub App installation per Convex org” model; extend with more indexes if you add multiple installations per org.

### 3.6 Audit log as append-only table

- **Decision:** No updates or deletes; only inserts. `resourceType` + `resourceId` + `metadata` for traceability.
- **Tradeoff:** Grows unbounded; use retention + archival for long-term compliance and cost control.

---

## 4. Recommended Convex Patterns

1. **Auth in every protected path:** In queries/mutations that are org-scoped, resolve `userId` from Clerk (e.g. via `ctx.auth`) and load membership with `by_org_user`; reject if no membership or insufficient role.
2. **Idempotent sync:** When processing Clerk webhooks or OAuth callbacks, use `by_clerk_org_id` / `by_clerk_user_id` / `by_org_user` to upsert (get or create) so repeated deliveries don’t create duplicates.
3. **Uniqueness in application code:** Convex has no unique constraints. Enforce “one membership per (org, user)” and “one slug per org” in mutations (check by index then insert/update).
4. **Pagination for large lists:** Use `.take(n)` or Convex pagination APIs on `by_org`, `by_user`, and `by_org_creation_time` instead of unbounded `.collect()` where tables can grow large.
5. **Staged indexes:** When adding new indexes to tables that already have a lot of data, use [staged indexes](https://docs.convex.dev/database/reading-data/indexes#staged-indexes) to avoid blocking deploys during backfill.

---

## 5. Event ingestion (future)

For “millions of GitHub/GitLab events daily”, keep this schema for **identity and configuration** only. Ingested events (PRs, pushes, deployments) should live in separate tables, e.g.:

- `events` or `raw_events`: keyed by `(orgId, projectId, _creationTime)` or `(integrationId, externalEventId)` for idempotency.
- Aggregations (velocity, DORA, etc.) in materialized tables or derived in queries, with indexes aligned to dashboard and reporting access patterns.

That keeps the multi-tenant and RBAC model here stable while scaling event volume independently.
