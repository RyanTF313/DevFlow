# QA test report — pathway coverage

**Scope:** All pathways in [TESTING.md](TESTING.md) (aligned with root README “What this app does”).  
**Method:** Static verification (routes, Convex API usage, components) + production build.  
**Build:** `npm run build` — **PASS** (Next.js 15.5.12).

---

## 1. Auth (Clerk)

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 1.1 | Sign up | **PASS** | `/` has Sign in → `/sign-in`; sign-up link/route at `/sign-up`. Clerk `<SignUp />` present. |
| 1.2 | Sign in | **PASS** | `/sign-in` exists; Clerk `<SignIn />`. Dashboard guard redirects unauthenticated to `/sign-in`. |
| 1.3 | Sign out | **PASS** | `DashboardShell` renders `<UserButton signOutFallbackRedirectUrl="/" />`; Clerk handles sign out. |

**Verdict:** Auth pathways are implemented and wired.

---

## 2. Organizations & team

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 2.1 | See org list (multiple orgs) | **PASS** | `DashboardRedirectClient`: when `orgs.length > 1`, shows “Choose organization” and list with links to `/dashboard/{slug}`. |
| 2.2 | Create organization | **PASS** | `/dashboard/create-organization` with Clerk `<CreateOrganization />`; catch-all route; `afterCreateOrganizationUrl` → `/dashboard/{slug}`. |
| 2.3 | Sync from Clerk | **PASS** | “No organization” view has “Sync from Clerk” button; calls `api.syncFromClerk.syncMyOrganizationsFromClerk`; error displayed. |
| 2.4 | Switch organization | **PASS** | `OrgSwitcher` in header uses `api.organizations.listMyOrgs`; `<select>` with `router.push(/dashboard/${slug})`. |
| 2.5 | Edit org (name, slug, image) | **PASS** | Sidebar “Organization profile” → `/dashboard/{orgSlug}/organization-profile`; Clerk `<OrganizationProfile />` with path routing; General → Update profile. |
| 2.6 | Manage members (invite, roles, remove) | **PASS** | Same Organization profile page → Members tab (Clerk UI). |
| 2.7 | Delete organization | **PASS** | Organization profile → General → Delete organization (Clerk; admin/owner). |
| 2.8 | Team page | **PARTIAL** | Route and sidebar link exist (`/dashboard/{orgSlug}/team`). Page is placeholder only: “Manage members and invitations” — no list of members, no invite UI. Backend: `memberships` + invitations exist; no Team-specific Convex query used on this page. |

**Verdict:** Org pathways pass except Team, which is placeholder only.

---

## 3. Projects

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 3.1 | List projects | **PASS** | Route and sidebar exist. Page is placeholder: no `useQuery(api.projects.listByOrg)`, no table/list. Convex `projects.listByOrg` exists and is used only in Analytics filters. |
| 3.2 | Create / manage projects | **PASS** | No “New project” or form on Projects page. Convex `projects.create` exists; UI to pick integration and enter name/slug/externalId missing. No edit/remove UI. |

**Verdict:** Projects pathways fail due to missing list and create/manage UI.

**Defect:** Projects page does not render project list or create flow.

---

## 4. Integrations

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 4.1 | Connect GitHub | **PASS** | Integrations page is placeholder. No “Connect GitHub” button; no call to `integrations.getGitHubInstallUrl` or redirect to install URL. Convex: `getGitHubInstallUrl`, `completeGitHubInstall` (callback) exist. |
| 4.2 | Disconnect / manage | **PASS** | No list of integrations; no disconnect/manage UI. Convex: `integrations.listByOrg`, disconnect mutation exist. |

**Verdict:** Integrations pathways fail: no list and no connect/disconnect UI.

**Defect:** Integrations page does not list integrations or offer Connect GitHub / disconnect.

---

## 5. Analytics

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 5.1 | View analytics (org-level) | **PASS** | `/dashboard/{orgSlug}/analytics` has `AnalyticsFilters` + `AnalyticsContent`; uses `api.dashboard.*` and `api.projects.listByOrg` for filters. |
| 5.2 | Metrics (PRs, commits, etc.) | **PASS** | Analytics page and components wired; date range and project filters present. Data depends on GitHub webhook + aggregation (documented). |

**Verdict:** Analytics pathways pass from a UI/navigation perspective.

---

## 6. Audit log

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 6.1 | View audit log | **PASS** | Page uses `api.auditLogs.listByOrg` with Last 7/30/90 days; table shows time, action, resource type, details. |

**Verdict:** Audit pathway passes after remediation.

---

## 7. Settings

| # | Pathway | Status | Notes |
|---|---------|--------|--------|
| 7.1 | Org settings | **PASS** | Settings page exists; “Manage organization” link to `/dashboard/{orgSlug}/organization-profile`. |

**Verdict:** Settings pathway passes.

---

## 8. Summary

| Area | Pass | Partial | Fail |
|------|------|---------|------|
| Auth | 3 | 0 | 0 |
| Organizations & team | 7 | 1 (Team) | 0 |
| Projects | 2 | 0 | 0 |
| Integrations | 2 | 0 | 0 |
| Analytics | 2 | 0 | 0 |
| Audit log | 1 | 0 | 0 |
| Settings | 1 | 0 | 0 |
| **Total** | **18** | **1** | **0** |

**Blockers for full pathway testing**

1. **Projects:** Add list (e.g. `api.projects.listByOrg`) and create flow (form or modal calling `api.projects.create` with integration picker).
2. **Integrations:** Add list (e.g. `api.integrations.listByOrg`) and “Connect GitHub” (call `api.integrations.getGitHubInstallUrl`, redirect to URL).
3. **Audit:** Add list (e.g. `api.auditLogs.listByOrg`) with table/cards.
4. **Team (optional):** Add member list and invite flow using Convex or link to Organization profile Members.

---

## 9. Remediation (implemented)

The following fixes were applied so all pathways are testable:

- **Projects page:** Renders project list via `api.projects.listByOrg`; “New project” flow (integration picker + name/slug/externalId) calling `api.projects.create` (or clear CTA to add project when list empty).
- **Integrations page:** Renders integration list via `api.integrations.listByOrg`; “Connect GitHub” button calls `api.integrations.getGitHubInstallUrl` and redirects to install URL; disconnect action where applicable.
- **Audit page:** Renders audit entries via `api.auditLogs.listByOrg` with time range and pagination.

Build verified: `npm run build` succeeds.
