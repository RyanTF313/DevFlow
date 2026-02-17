# DevFlow Dashboard — Folder & Module Structure

Domain-driven structure for a Convex + Next.js enterprise app: bounded contexts, clear ownership, and scalable layout for teams.

---

## 1. Principles

- **Bounded contexts:** Group by domain (org, projects, integrations, analytics, audit). Each domain owns its Convex functions and its UI surface.
- **Convex as backend:** No separate “API layer”; Convex queries/mutations/actions are the API. Organize them by domain, not by type (queries vs mutations).
- **Single schema:** Convex has one schema; we keep it in one file but can export validators from `convex/lib/schema` if it grows.
- **Shared lib:** Cross-cutting code (auth, permissions, errors, validation) lives under `convex/lib` and `lib/` (frontend). No domain logic in shared lib.
- **Route-based layout:** Next.js App Router uses `[orgSlug]` for tenant scope; dashboard features nest under it.

---

## 2. Repository Layout (High Level)

```
DevFlow/
├── app/                    # Next.js App Router
│   ├── (marketing)/        # Public: landing, pricing
│   ├── (auth)/             # Sign-in, sign-up, onboarding
│   ├── (dashboard)/        # Authenticated app
│   │   └── [orgSlug]/      # Org-scoped layout & routes
│   ├── api/                # API routes (webhooks, cron → Convex)
│   └── layout.tsx
├── components/
│   ├── ui/                 # Primitives, design system
│   └── features/           # Domain-specific UI (optional grouping)
├── convex/                 # Convex backend
│   ├── _generated/         # Generated (do not edit)
│   ├── lib/                # Shared: auth, permissions, errors, validation
│   ├── domains/            # Domain modules (queries, mutations, actions)
│   ├── schema.ts
│   ├── auth.config.ts
│   └── http.ts             # HTTP router (webhooks)
├── lib/                    # Frontend shared: client, hooks, utils
├── hooks/
├── types/
└── docs/
```

---

## 3. Convex Structure (`convex/`)

### 3.1 Root Files

| File | Purpose |
|------|--------|
| `schema.ts` | Single Convex schema; export validators if needed. |
| `auth.config.ts` | Clerk (or other) JWT config. |
| `http.ts` | HTTP router: Clerk webhooks, GitHub/GitLab webhooks, cron endpoints that call internal mutations/actions. |

### 3.2 `convex/lib/` — Shared, Cross-Cutting

Used by multiple domains. No business rules; only infrastructure and conventions.

| Path | Purpose |
|------|--------|
| `lib/auth.ts` | `getCurrentUser`, `requireMembership`, `requireOrgRole`, `requireMinOrgRole`. |
| `lib/permissions.ts` | `Permission.*`, `requirePermission`, `can`, `getMembershipIfAllowed`. |
| `lib/errors.ts` | Centralized error types / codes for client handling (optional). |
| `lib/validation.ts` | Reusable validators (e.g. slug, externalId) if not in schema. |

### 3.3 `convex/domains/` — Domain Modules

Each domain owns its **queries, mutations, and actions**. One folder per bounded context; files inside can be one-per-resource or one-per-use-case.

**Naming:** Export names are the public API (e.g. `projects.listByOrg`, `organizations.getBySlug`). File names are for developers; Convex does not require a specific naming pattern.

Suggested layout:

```
convex/domains/
├── org/                    # Organizations, memberships, invitations
│   ├── organizations.ts    # getBySlug, listMyOrgs, updateSettings, remove
│   ├── members.ts          # list, invite, changeRole, remove (with RBAC)
│   └── invitations.ts      # list, create, accept, revoke
├── projects/               # Tracked repos
│   ├── projects.ts         # listByOrg, getByOrgAndSlug, create, update, remove
│   └── (future: projectSettings.ts if it grows)
├── integrations/           # GitHub/GitLab OAuth and connection lifecycle
│   └── integrations.ts     # listByOrg, get, connect, disconnect, refresh
├── analytics/              # Read-only analytics, DORA, velocity (future)
│   └── metrics.ts         # queries only; heavy reads, possibly aggregated tables
└── audit/                 # Audit log (append-only, read by managers)
    └── auditLogs.ts       # append (internal), listByOrg (with permission)
```

**Cross-domain calls:** Domains can call each other via `ctx.runQuery(api.domains.projects.projects.listByOrg, …)` or by importing internal helpers. Prefer **internal mutations** for webhooks (e.g. `internal.domains.org.organizations.upsertFromClerk`) so only your backend can invoke them.

**Convex path convention:** Convex discovers functions by path. So `convex/domains/org/organizations.ts` exports like `query({ ... })` and the client calls `api.domains.org.organizations.getBySlug`. If you prefer shorter names, you can use `convex/org/organizations.ts` and `api.org.organizations.getBySlug` (no `domains` in path). The doc uses `domains` to make bounded contexts explicit.

---

## 4. Next.js Structure (`app/`)

### 4.1 Route Groups

| Segment | Purpose |
|---------|--------|
| `(marketing)` | Public: `/`, `/pricing`, `/terms`. No auth required. |
| `(auth)` | Sign-in, sign-up, accept-invite. Redirect to dashboard when authenticated. |
| `(dashboard)` | All authenticated app; layout provides Convex + Clerk and org context. |
| `(dashboard)/[orgSlug]` | Org-scoped layout: resolve org by slug, enforce membership (e.g. via Convex query or middleware). Child routes are tenant-scoped. |

### 4.2 Dashboard Routes Under `[orgSlug]`

Mirror domains where it helps; keep routes shallow and readable.

```
app/(dashboard)/[orgSlug]/
├── layout.tsx              # Org layout: resolve org, org switcher, nav
├── page.tsx                # Dashboard home (overview)
├── projects/
│   ├── page.tsx            # List projects
│   ├── new/page.tsx
│   └── [projectSlug]/page.tsx
├── integrations/
│   └── page.tsx
├── team/                    # Members, invitations
│   └── page.tsx
├── analytics/               # Or /insights, /dora
│   └── page.tsx
├── audit/
│   └── page.tsx
└── settings/
    └── page.tsx
```

### 4.3 `app/api/`

Use for webhooks and external callbacks that then call Convex (HTTP action or server-side Convex client).

- `app/api/webhooks/clerk/route.ts` → verify Clerk webhook, call Convex HTTP or internal mutations.
- `app/api/webhooks/github/route.ts` (optional) if you don’t host the webhook in Convex `http.ts`.

Prefer **Convex HTTP actions** (`convex/http.ts`) for webhooks when possible so secrets and logic stay in Convex; use Next.js API routes when you need Next middleware or Vercel-only features.

---

## 5. Frontend Code Outside `app/`

| Directory | Purpose |
|-----------|--------|
| `components/ui/` | Buttons, inputs, cards, tables — design system. No Convex calls. |
| `components/features/` | Optional: feature components that use `useQuery`/`useMutation`. Can mirror domains: `features/projects/ProjectList.tsx`. |
| `lib/` | Convex client setup, env helpers, shared utils. |
| `hooks/` | `useOrg`, `usePermission`, `useConvexAuth` wrappers, etc. |
| `types/` | Shared TS types; re-export Convex `Doc<>` / `Id<>` from generated types if needed. |

Keep **domain logic and permission rules in Convex**; frontend stays thin (call API, show loading/error, redirect).

---

## 6. Moving Existing Code Into This Structure

Current files and a suggested move:

| Current | Suggested |
|---------|-----------|
| `convex/organizations.ts` | `convex/domains/org/organizations.ts` |
| `convex/projects.ts` | `convex/domains/projects/projects.ts` |
| `convex/lib/auth.ts` | Keep in `convex/lib/auth.ts` |
| `convex/lib/permissions.ts` | Keep in `convex/lib/permissions.ts` |

After moving, client imports change from `api.organizations.getBySlug` to `api.domains.org.organizations.getBySlug` (or `api.org.organizations.getBySlug` if you drop the `domains` segment). Convex does not care about folder depth; it exposes all exported queries/mutations/actions under a path derived from the file path.

---

## 7. Convex Import Paths and `api` Object

Convex generates `api` from the folder structure. Examples:

- `convex/domains/org/organizations.ts` → `api.domains.org.organizations.getBySlug`, etc.
- `convex/domains/projects/projects.ts` → `api.domains.projects.projects.listByOrg`, etc.

If you prefer shorter names, use flatter folders:

- `convex/org/organizations.ts` → `api.org.organizations.getBySlug`
- `convex/projects/projects.ts` → `api.projects.projects.listByOrg` (or rename file to `index.ts` and get `api.projects.listByOrg` if Convex supports index).

Check Convex docs for how `index.ts` is resolved. Typically the path is the folder path + file name. So `convex/org/organizations.ts` gives `api.org.organizations.*`.

### 7.1 Alternative: flat Convex paths (no `domains/`)

If you prefer shorter API names, put domain folders directly under `convex/`:

- `convex/org/organizations.ts` → `api.org.organizations.getBySlug`
- `convex/projects/projects.ts` → `api.projects.projects.listByOrg`

Rename `projects.ts` to `index.ts` in that folder if your Convex version exposes it as `api.projects.listByOrg`. Same principles (one folder per domain, shared lib) apply; only the `api.*` path changes.

---

## 8. Summary

| Layer | Location | Ownership |
|-------|----------|-----------|
| Schema & auth config | `convex/schema.ts`, `convex/auth.config.ts` | Shared |
| HTTP (webhooks) | `convex/http.ts` | Shared |
| Auth & RBAC helpers | `convex/lib/` | Shared |
| Domain logic & data access | `convex/domains/<domain>/` | Per domain |
| Routes & layout | `app/(dashboard)/[orgSlug]/...` | Per feature/domain |
| UI primitives | `components/ui/` | Shared |
| Feature components | `components/features/` (optional) | Per feature |
| Client utils & hooks | `lib/`, `hooks/` | Shared |

This keeps a single Convex schema and a single backend surface while scaling by domain and keeping team boundaries clear.
