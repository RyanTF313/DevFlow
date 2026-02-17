# Convex domains (bounded contexts)

Each subfolder is a **domain module** that owns its Convex functions:

- **org** — Organizations, members, invitations (Clerk sync lives in `http.ts` or `org/webhooks`)
- **projects** — Tracked repos; CRUD and listing
- **integrations** — GitHub/GitLab OAuth and connection lifecycle
- **analytics** — Read-only metrics, DORA, velocity (queries + materialized data)
- **audit** — Audit log append and list

**Convention:** One file per aggregate or resource (e.g. `organizations.ts`, `members.ts`). Export `query`, `mutation`, `action` from these files. Use `convex/lib/auth` and `convex/lib/permissions` for auth and RBAC.

**API path:** Files here are exposed under `api.domains.<domain>.<fileName>.<functionName>` (e.g. `api.domains.org.organizations.getBySlug`). See `docs/ARCHITECTURE.md` for the full layout.
