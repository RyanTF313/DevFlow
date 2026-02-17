# App Shell Architecture: Dashboard, Org Switching, Protected Routes

Design for the Next.js App Router app shell: provider hierarchy, org-scoped layout, navigation, org switcher, and how routes are protected.

---

## 1. Goals

- **Single shell for all dashboard routes:** Sidebar + header (org switcher, user menu) wrap every org-scoped page.
- **Org switching:** User can switch org without losing auth; URL changes to `/[newOrgSlug]/...` and Convex enforces membership.
- **Protected routes:** Unauthenticated users cannot reach dashboard; invalid or forbidden org shows a clear state (404 or "no access").
- **Convex as source of truth for access:** Org resolution and "can I see this org?" come from Convex (`getBySlug`), not from Clerk org context alone.

---

## 2. Route Hierarchy

```
/                           → (marketing) or redirect to dashboard
/sign-in, /sign-up          → (auth)
/dashboard                  → redirect to /dashboard/[firstOrgSlug] or org picker
/dashboard/[orgSlug]        → org-scoped shell (sidebar + nav)
/dashboard/[orgSlug]/projects
/dashboard/[orgSlug]/integrations
/dashboard/[orgSlug]/team
/dashboard/[orgSlug]/analytics
/dashboard/[orgSlug]/audit
/dashboard/[orgSlug]/settings
```

**Design choice:** Use `/dashboard/[orgSlug]/...` (not `/ [orgSlug]/...`) so marketing and auth stay at the root and the dashboard is explicitly namespaced. Alternative: `/(dashboard)/[orgSlug]/...` with route group so the URL is `/[orgSlug]/...`; both are valid. This doc uses `dashboard` in the path for clarity.

---

## 3. Provider Hierarchy

Order matters: Clerk must wrap Convex so the Convex provider can use Clerk's auth.

```
RootLayout
  └── ClerkProvider (signOutFallbackRedirectUrl, etc.)
        └── ConvexClientProvider (ConvexProviderWithClerk + useAuth)
              └── {children}  → app content
```

- **ClerkProvider:** Wraps the app; provides auth state and org context. Configure in `app/layout.tsx` (server component) and pass `publishableKey`.
- **ConvexClientProvider:** Client component that wraps children with `ConvexProviderWithClerk` and passes Clerk's `useAuth`. Creates the Convex client with `NEXT_PUBLIC_CONVEX_URL`.

Both providers are required for the dashboard; public (marketing) pages still get them but don't need auth.

---

## 4. Protected Routes: Two Layers

### 4.1 Layer 1: Authenticated (dashboard gate)

- **Where:** `app/(dashboard)/layout.tsx`.
- **Logic:** If the user is not authenticated (Convex auth not ready or no token), redirect to `/sign-in`. Use `useConvexAuth()` in a client component so Convex has validated the token before rendering dashboard content.
- **Implementation:** A client `DashboardAuthGuard` that renders `children` when `isAuthenticated`, otherwise redirects to `/sign-in` (or shows a loading state while `isLoading`). The dashboard layout renders this guard and then children.

### 4.2 Layer 2: Org membership (org-scoped shell)

- **Where:** `app/(dashboard)/[orgSlug]/layout.tsx` and its inner client shell.
- **Logic:** Resolve org by slug via Convex `organizations.getBySlug`. That query already enforces membership (requirePermission ORG_VIEW_SETTINGS). If the query returns `null` (invalid slug or not a member), show a dedicated view: "Organization not found" or "You don't have access" with a link to org picker or dashboard home—do not render the sidebar with empty org.
- **Implementation:** A client component receives `orgSlug` from the layout (from `params`). It runs `useQuery(api.organizations.getBySlug, { slug: orgSlug })`. States: loading → show skeleton or spinner; org null → show NotFoundOrForbidden; org present → render sidebar + org switcher + children.

**Why Convex for org resolution:** Authorization lives in Convex (memberships). Clerk may know "current org" for UI, but we never trust it for access. Calling `getBySlug` ensures the user is a member and gets the org document; 403 is handled by the query returning null (or throwing, depending on how you surface errors).

---

## 5. Org Switcher

**Requirements:** Show current org (name/slug); allow switching to another org the user belongs to; persist selection in the URL (no global "current org" state that diverges from the path).

**Options:**

1. **Clerk `<OrganizationSwitcher />`**  
   Renders Clerk's UI; switching updates Clerk's active org. You must then **sync URL** to `/[orgSlug]/...` by reading the active org's slug (from Clerk or Convex) and calling `router.push(/dashboard/${slug}/...)`. Keeps Clerk and URL in sync.

2. **Custom switcher with Convex**  
   Use `useQuery(api.organizations.listMyOrgs)` to list orgs. Current org is derived from the URL (`params.orgSlug`), not from Clerk. On select, `router.push(/dashboard/${selected.slug}/...)`. No need to set Clerk's active org for authorization (Convex uses JWT subject + membership), but you can optionally set it for Clerk's other features (e.g. billing).

**Recommendation:** Custom switcher driven by Convex `listMyOrgs` and URL. Current org = whatever `orgSlug` is in the path. On switch, navigate to ` /dashboard/[newSlug]/...` (same subpath). Simpler and keeps a single source of truth (URL + Convex). Optional: after navigation, call Clerk's `setActive` so Clerk's org matches for any Clerk-side logic.

**Placement:** Header of the org-scoped shell (top-right or next to sidebar logo). Often a dropdown: current org name + chevron; open shows list of orgs; click → navigate.

---

## 6. Navigation Layout

- **Sidebar:** Left; fixed or collapsible. Links: Dashboard (overview), Projects, Integrations, Team, Analytics, Audit, Settings. Each link: `/dashboard/[orgSlug]/<segment>`. Use `useParams()` or a small hook `useOrgSlug()` so the sidebar doesn't need the slug passed down from layout (it can read params).
- **Header:** Right side: org switcher, user button (Clerk `<UserButton />`).
- **Main:** Scrollable content area; `{children}` from the org layout.

**Active link:** Compare `pathname` to the segment (e.g. `pathname.includes('/projects')`) to highlight the nav item. Use `usePathname()` from `next/navigation`.

**Responsive:** On small screens, sidebar can collapse to a hamburger + drawer. Details are implementation-specific.

---

## 7. Dashboard Home and Org Picker

- **`/dashboard`:** No org in path. Options:  
  (A) Redirect to `/dashboard/[firstOrgSlug]` where `firstOrgSlug` is the first org from `listMyOrgs` (or a default).  
  (B) Render an org picker page: "Select an organization" with cards/list of orgs from `listMyOrgs`; click → `/dashboard/[slug]`.  

Recommendation: (A) with fallback: if user has one org, redirect; if multiple, redirect to first (or show a minimal picker). If zero orgs, show "You're not in any organization yet" and CTA to create one (Clerk) or accept invite.

- **`/dashboard/[orgSlug]/page.tsx`:** Overview page (home for that org): summary cards, recent activity, links to projects/analytics. No special protection beyond the org layout's `getBySlug` check.

---

## 8. Loading and Error States

- **Auth loading:** While `useConvexAuth().isLoading`, show a full-screen loading state in the dashboard layout so we don't flash sign-in then dashboard.
- **Org loading:** While `getBySlug` is loading, show a skeleton for the shell (sidebar + header placeholders, no content). Avoid showing "not found" until the query has resolved.
- **Org null:** After load, if org is null, render a dedicated "Organization not found or you don't have access" page with link to `/dashboard` (org picker or first org).
- **Errors:** If a Convex query throws (e.g. network), surface a small error boundary or inline message; don't crash the whole shell.

---

## 9. File and Component Map

| File / component | Responsibility |
|------------------|----------------|
| `app/layout.tsx` | Root HTML; ClerkProvider; ConvexClientProvider; global styles. |
| `components/providers/ConvexClientProvider.tsx` | Client component: ConvexReactClient + ConvexProviderWithClerk(useAuth). |
| `app/(dashboard)/layout.tsx` | Renders DashboardAuthGuard + children. Server or client wrapper. |
| `components/dashboard/DashboardAuthGuard.tsx` | Client: useConvexAuth; redirect if !isAuthenticated; loading state; else children. |
| `app/(dashboard)/dashboard/[[...slug]]/layout.tsx` | Or `app/(dashboard)/[orgSlug]/layout.tsx`: passes orgSlug to DashboardShell. |
| `components/dashboard/DashboardShell.tsx` | Client: useQuery(getBySlug), OrgSwitcher, AppSidebar, main content. Handles org null. |
| `components/dashboard/AppSidebar.tsx` | Nav links with usePathname + useParams for orgSlug. |
| `components/dashboard/OrgSwitcher.tsx` | useQuery(listMyOrgs), current from params; on select → router.push. |
| `hooks/use-org-slug.ts` | useParams().orgSlug (for [orgSlug] routes). |
| `app/(dashboard)/dashboard/page.tsx` | Redirect to first org or org picker. |
| `app/(dashboard)/[orgSlug]/page.tsx` | Org home (overview). |

Use route group `(dashboard)` so the segment "dashboard" can be either in or out of the path; this doc assumes paths like `/dashboard/[orgSlug]` so the URL is explicit.

---

## 10. Middleware (Optional)

Clerk's `clerkMiddleware()` can protect routes by redirecting unauthenticated users to sign-in. You can protect `/(dashboard)/*` in middleware so the redirect happens before the layout runs. That reduces the chance of flashing dashboard content. Alternatively, rely only on the dashboard layout's auth guard; middleware is an optimization and must allow public routes (marketing, auth, API).

---

## 11. Implementation Notes

- **Path alias:** Ensure `tsconfig.json` has `"@/*": ["./*"]` (or `["./src/*"]`) so imports like `@/components/...` and `@/convex/_generated/api` resolve.
- **Params in Next 15:** `layout.tsx` receives `params` as a Promise; use `const { orgSlug } = await params`. In Next 14, `params` may be synchronous.
- **Convex generated files:** Run `npx convex dev` so `convex/_generated/api` and `dataModel` exist; the dashboard imports `api.organizations.getBySlug` and `api.organizations.listMyOrgs`.
- **Clerk env:** Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`; create `/sign-in` and `/sign-up` routes (e.g. with Clerk's SignIn/SignUp components) or use Clerk's hosted pages.

---

## 12. Summary

| Concern | Approach |
|---------|----------|
| Auth gate | Dashboard layout → client AuthGuard using useConvexAuth; redirect to sign-in if not authenticated. |
| Org gate | Org layout → client Shell that calls getBySlug(slug); if null, show not-found/forbidden; else render nav + children. |
| Org switcher | Custom component using listMyOrgs; current org = URL orgSlug; on select, router.push(/dashboard/[slug]/...). |
| Nav | Sidebar with links to /dashboard/[orgSlug]/projects etc.; active state from pathname. |
| Dashboard home | /dashboard redirects to first org or org picker; /dashboard/[orgSlug] is org overview. |

This keeps the app shell predictable, URL-driven, and aligned with Convex-backed authorization.
