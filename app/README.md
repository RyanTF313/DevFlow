# Next.js App Router

- **(marketing)** — Public routes: `/`, `/pricing`. No auth.
- **(auth)** — Sign-in, sign-up, accept invite. Redirect to dashboard when logged in.
- **(dashboard)** — Authenticated app. Layout: Convex + Clerk providers.
- **(dashboard)/[orgSlug]/** — Org-scoped dashboard: projects, integrations, team, analytics, audit, settings.
- **api/** — Webhooks and server-only endpoints that call Convex (e.g. Clerk webhook).

See `docs/ARCHITECTURE.md` for the full route and module structure.
