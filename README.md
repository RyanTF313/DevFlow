# DevFlow

Engineering team performance and delivery visibility: multi-tenant dashboard with Convex, Next.js, and Clerk.

---

## What this app does

- **Organizations & team** — Invite members, manage roles (owner, admin, member).
- **Projects** — Track repos; link to GitHub (or other) integrations.
- **Integrations** — Connect GitHub (OAuth + webhooks) to sync push/PR events.
- **Analytics** — Aggregated metrics (PRs, commits, deployments, cycle time) per project and org; date-range filters.
- **Audit log** — Who did what, per org (with permission).
- **Settings** — Org profile and preferences.

Auth is **Clerk**; data and business logic live in **Convex**. The frontend is **Next.js** (App Router).

**How do I manage organizations?**  
Create, edit, and delete organizations **from the app**: use **Create organization** (when you have no orgs) and **Organization profile** (sidebar or Settings) for name/slug, members, and delete. Clerk syncs to Convex via a webhook. See **[docs/CLERK_ORGANIZATIONS.md](docs/CLERK_ORGANIZATIONS.md)** for webhook setup and details.

**How do I add GitHub integrations for the Analytics tab?**  
Create a GitHub App, set Convex env vars (`GITHUB_APP_SLUG`, `NEXT_PUBLIC_APP_URL`, `GITHUB_WEBHOOK_SECRET`), then in the app use **Integrations** → Connect GitHub and **Projects** → New project (with External ID = `owner/repo`). Configure the GitHub App webhook to point at Convex. See **[docs/GITHUB_ANALYTICS_SETUP.md](docs/GITHUB_ANALYTICS_SETUP.md)** for the full steps.

**Where do I get all the URLs and keys for Convex, Clerk, and GitHub?**  
In the app, go to **Dashboard** → **Integration setup** (or **Settings** → Integration setup, or open **/dashboard/setup**). That page shows your app URL, Convex HTTP base, Clerk webhook URL, GitHub callback and webhook URLs (with copy buttons), and exactly what to set in each dashboard so you don’t have to switch between the three apps.

---

**How do I test everything?**  
See **[docs/TESTING.md](docs/TESTING.md)** for step-by-step pathways to test each feature (auth, organizations & team, projects, integrations, analytics, audit log, settings).

---

## How to run it

See **[docs/GETTING_STARTED.md](docs/GETTING_STARTED.md)** for:

- Running locally (first time): install, Convex dev, Clerk, env vars, `npm run dev`.
- Deploying on Vercel: GitHub, Convex prod, Clerk prod, env vars, deploy.

---

## How the app is built (docs)

| Doc | What it covers |
|-----|-----------------|
| **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** | Folder layout, Convex vs Next.js structure, route groups, domains, `api` paths. **Start here** for “how the app is organized.” |
| **[docs/DATA_MODEL.md](docs/DATA_MODEL.md)** | Convex schema: tables, relations, indexes. |
| **[docs/RBAC.md](docs/RBAC.md)** | Roles and permissions; who can do what per org. |
| **[docs/CLERK_CONVEX_AUTH.md](docs/CLERK_CONVEX_AUTH.md)** | How Clerk (JWT, webhooks) plugs into Convex; user/org sync. |
| **[docs/APP_SHELL.md](docs/APP_SHELL.md)** | App shell: layout, providers, dashboard redirect, path aliases. |

**Features & data flow**

| Doc | What it covers |
|-----|-----------------|
| **[docs/GITHUB_INTEGRATION.md](docs/GITHUB_INTEGRATION.md)** | GitHub App / OAuth: install flow, callback, scopes. |
| **[docs/GITHUB_WEBHOOK_PIPELINE.md](docs/GITHUB_WEBHOOK_PIPELINE.md)** | Webhook receipt → delivery row → process → repoEvents. |
| **[docs/ANALYTICS_AGGREGATION.md](docs/ANALYTICS_AGGREGATION.md)** | repoEvents → projectDailyMetrics aggregation; crons. |
| **[docs/BACKGROUND_AGGREGATION.md](docs/BACKGROUND_AGGREGATION.md)** | Retention, batching, and background job design. |
| **[docs/METRICS_DEFINITIONS.md](docs/METRICS_DEFINITIONS.md)** | Definitions of PRs opened/merged, commits, deployments, cycle time, etc. |
| **[docs/DASHBOARD_QUERIES.md](docs/DASHBOARD_QUERIES.md)** | Dashboard Convex queries (metrics, date range, projects). |
| **[docs/FRONTEND_ANALYTICS_ARCHITECTURE.md](docs/FRONTEND_ANALYTICS_ARCHITECTURE.md)** | How the analytics UI talks to Convex and uses filters. |

**Operations & deployment**

| Doc | What it covers |
|-----|-----------------|
| **[docs/DEPLOYMENT_STRATEGY.md](docs/DEPLOYMENT_STRATEGY.md)** | Vercel + Convex + Clerk envs; secrets; prod vs preview. |
| **[docs/LOGGING_AND_MONITORING.md](docs/LOGGING_AND_MONITORING.md)** | Logging, log streaming, and monitoring. |

**Other**

| Doc | What it covers |
|-----|-----------------|
| **[docs/CRITIQUE.md](docs/CRITIQUE.md)** | Principal-engineer-style critique and mitigations. |
| **[app/README.md](app/README.md)** | Next.js route summary (marketing, auth, dashboard, api). |

---

## Repo layout (short)

- **`app/`** — Next.js App Router: marketing, auth, dashboard under `(dashboard)/[orgSlug]/…`.
- **`convex/`** — Backend: schema, auth config, HTTP router, `lib/` (auth, permissions), and domain modules (organizations, projects, integrations, analytics, audit, etc.).
- **`components/`** — UI and feature components.
- **`docs/`** — All of the above documentation.

For full layout and conventions, see **docs/ARCHITECTURE.md**.
