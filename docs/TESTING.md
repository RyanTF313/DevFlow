# Testing pathways

Step-by-step paths to test everything described in the root README under **What this app does**. Use this after the app is running locally (see [GETTING_STARTED.md](GETTING_STARTED.md)).

---

## Auth (Clerk)

| What to test | Pathway |
|--------------|---------|
| **Sign up** | 1. Open `/`. 2. Click **Sign in**. 3. Use the sign-up link or go to `/sign-up`. 4. Complete sign-up. |
| **Sign in** | 1. Open `/`. 2. Click **Sign in** (or go to `/sign-in`). 3. Sign in. |
| **Sign out** | 1. Be signed in and on any dashboard page. 2. Click the user avatar (top right) → **Sign out**. |

---

## Organizations & team

| What to test | Pathway |
|--------------|---------|
| **See org list (multiple orgs)** | 1. Sign in. 2. Go to `/dashboard`. 3. If you have 2+ orgs, you see **Choose organization** with a list; click one to open it. |
| **Create organization** | 1. Sign in. 2. Go to `/dashboard`. 3. If you have no orgs: click **Create organization**. 4. If you have orgs: click **Create another organization** (bottom of the list), or go to `/dashboard/create-organization`. 5. Enter name (and slug if enabled in Clerk). 6. Submit; you’re redirected to the new org’s dashboard. |
| **Sync orgs from Clerk** | 1. Sign in. 2. Go to `/dashboard`. 3. If you see **No organization**, click **Sync from Clerk** (ensure `CLERK_SECRET_KEY` is set in Convex). 4. Orgs from Clerk appear; pick one. |
| **Switch organization** | 1. Be in an org dashboard (e.g. `/dashboard/my-org`). 2. Use the **org dropdown** in the header (next to the user avatar). 3. Select another org. |
| **Edit org (name, slug, image)** | 1. Be in an org. 2. Sidebar → **Organization profile**, or **Settings** → **Manage organization**. 3. In Clerk’s UI: **General** → **Update profile**. |
| **Manage members (invite, roles, remove)** | 1. Be in an org. 2. Sidebar → **Organization profile**. 3. **Members** tab: invite, change role, or remove. |
| **Delete organization** | 1. Be in the org as admin/owner. 2. **Organization profile** → **General** → **Delete organization**. |
| **Team page** | 1. Be in an org. 2. Sidebar → **Team**. 3. View team (and any invite/role flows the app exposes there). |

**URLs**

- Dashboard (org list or redirect): `/dashboard`
- **Integration setup** (URLs, endpoints, env vars for Convex/Clerk/GitHub): `/dashboard/setup`
- Create organization: `/dashboard/create-organization`
- Organization profile (edit/members/delete): `/dashboard/{orgSlug}/organization-profile`
- Team: `/dashboard/{orgSlug}/team`
- Settings: `/dashboard/{orgSlug}/settings`

---

## Projects

| What to test | Pathway |
|--------------|---------|
| **List projects** | 1. Be in an org. 2. Sidebar → **Projects**. 3. See list at `/dashboard/{orgSlug}/projects`. |
| **Create / manage projects** | 1. **Projects** page. 2. Use **New project** (or equivalent) to add a repo; follow form. 2. Edit or remove from the list if the UI supports it. |

**URL**

- Projects: `/dashboard/{orgSlug}/projects`

---

## Integrations

| What to test | Pathway |
|--------------|---------|
| **Connect GitHub** | 1. Be in an org. 2. Sidebar → **Integrations**. 3. Connect GitHub (OAuth); complete install in GitHub and callback. 4. Return to Integrations; connection should show. |
| **Disconnect / manage integration** | 1. **Integrations** page. 2. Use disconnect or settings for the connected integration. |

**URL**

- Integrations: `/dashboard/{orgSlug}/integrations`

**Note:** GitHub webhook and Convex HTTP URL must be configured for push/PR events to sync (see [GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md)).

---

## Analytics

| What to test | Pathway |
|--------------|---------|
| **View analytics (org-level)** | 1. Be in an org. 2. Sidebar → **Analytics**. 3. See metrics at `/dashboard/{orgSlug}/analytics`; try date range and project filters. |
| **Metrics (PRs, commits, deployments, cycle time)** | 1. On **Analytics** page. 2. Change date range and project selection. 3. Confirm cards/sections for PRs, commits, deployments, cycle time (or DORA-style metrics) update. |

**URL**

- Analytics: `/dashboard/{orgSlug}/analytics`

**Note:** Data appears after GitHub webhook delivers events and aggregation has run (see [ANALYTICS_AGGREGATION.md](ANALYTICS_AGGREGATION.md)).

---

## Audit log

| What to test | Pathway |
|--------------|---------|
| **View audit log** | 1. Be in an org with audit permission. 2. Sidebar → **Audit**. 3. See list at `/dashboard/{orgSlug}/audit` (who did what, when). |

**URL**

- Audit: `/dashboard/{orgSlug}/audit`

**Note:** Entries are written when org/project/integration mutations run; only users with audit permission see the Audit link and data.

---

## Settings

| What to test | Pathway |
|--------------|---------|
| **Org settings** | 1. Be in an org. 2. Sidebar → **Settings**. 3. View org settings at `/dashboard/{orgSlug}/settings`. 4. Use **Manage organization** to open Clerk’s Organization profile (name, slug, members, delete). |

**URL**

- Settings: `/dashboard/{orgSlug}/settings`

---

## Quick reference: sidebar links (inside an org)

| Label | Path |
|-------|------|
| Overview | `/dashboard/{orgSlug}` |
| Projects | `/dashboard/{orgSlug}/projects` |
| Integrations | `/dashboard/{orgSlug}/integrations` |
| Team | `/dashboard/{orgSlug}/team` |
| Analytics | `/dashboard/{orgSlug}/analytics` |
| Audit | `/dashboard/{orgSlug}/audit` |
| Settings | `/dashboard/{orgSlug}/settings` |
| Organization profile | `/dashboard/{orgSlug}/organization-profile` |

Replace `{orgSlug}` with your org’s slug (e.g. `acme`).
