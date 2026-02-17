# Creating and syncing organizations

DevFlow uses **Clerk** for organization creation and membership. You can do **everything from the app**: create, edit, and delete organizations (and manage members) using Clerk’s components; a **webhook** syncs changes into Convex so the dashboard stays in sync.

| Action | Where in the app |
|--------|-------------------|
| **Create** | Dashboard → “Create organization” (when you have no orgs), or **Organization profile** in the sidebar. |
| **Edit** (name, slug, image) | **Organization profile** (sidebar) → General → Update profile. |
| **Members** (invite, roles, remove) | **Organization profile** → Members. |
| **Delete** | **Organization profile** → General → Delete organization (admins only). |

The **Organization profile** page is at `/dashboard/[orgSlug]/organization-profile`. It’s linked from the sidebar and from **Settings** (“Manage organization”).

---

## How to create an organization

### 1. Enable Organizations in Clerk

1. In [Clerk Dashboard](https://dashboard.clerk.com) → your application → **Configure** → **Organizations**.
2. Enable **Organizations** if it’s not already on.
3. **Organization slugs** — Optional but recommended. If enabled, users set a URL-friendly slug (e.g. `acme`) when creating an org; the app uses it in URLs (`/dashboard/acme`). If you leave slugs disabled, DevFlow derives a slug from the org name (and Clerk id) so the webhook still syncs correctly; you can turn slugs on or off without breaking sync.
4. Configure roles if needed (e.g. Owner, Admin, Member). DevFlow maps these to Convex roles (owner, admin, member, etc.).

### 2. Sync existing orgs (if you already have orgs in Clerk)

If you see organizations in Clerk but the dashboard says "No organization", use **Sync from Clerk**:

1. On the dashboard, when you see "No organization", click **Sync from Clerk**.
2. **First time only:** Add **`CLERK_SECRET_KEY`** in Convex (Dashboard → your deployment → **Settings** → **Environment Variables**). Use your Clerk **Secret key** from [Clerk Dashboard → API Keys](https://dashboard.clerk.com) (starts with `sk_`). This lets the sync action read your orgs from Clerk's API.
3. Click **Sync from Clerk** again. Your Clerk user, organizations, and memberships are copied into Convex; the org switcher will then show your orgs.

### 3. Configure the Clerk → Convex webhook (for future changes)

So that **new** organizations and edits in Clerk stay in sync automatically:

1. **Convex:** In your deployment (e.g. dev), go to **Settings** → **Environment Variables** (or **Secrets**).
2. Add **`CLERK_WEBHOOK_SECRET`** with the value from step 3 below (the signing secret for the Convex endpoint).

3. **Clerk:** In Clerk Dashboard → **Webhooks** → **Add endpoint**:
   - **Endpoint URL:**  
     `https://<your-convex-deployment>.convex.site/webhooks/clerk`  
     (Get the base URL from Convex Dashboard → your deployment → **HTTP actions** or **Settings**.)
   - **Subscribe to events:**  
     - `organization.created`  
     - `organization.updated`  
     - `organization.deleted`  
     - `user.created`  
     - `user.updated`  
     - `organizationMembership.created`  
     - `organizationMembership.updated`  
     - `organizationMembership.deleted`
   - After saving, open the endpoint and copy the **Signing secret** (starts with `whsec_...`). Put that same value in Convex as `CLERK_WEBHOOK_SECRET`.

4. Redeploy or restart Convex so the new env var is used (`npx convex dev` or `npx convex deploy`).

### 4. Create the organization

**From the app (recommended)**

1. When you have no orgs, the dashboard shows **Create organization**; click it (or go to `/dashboard/create-organization`).
2. Use Clerk’s create-org form (name, slug); after creating, you’re redirected to the new org’s dashboard.
3. The webhook syncs the org (and your membership) to Convex; the org appears in the org switcher.

**From the Clerk Dashboard**

1. In Clerk Dashboard → **Organizations** → **Create organization**.
2. Enter name and slug; add yourself (or others) as members.
3. The webhook syncs to Convex; refresh the DevFlow dashboard to see the org in the switcher.

---

## Sync flow (reference)

| Clerk event                     | Convex effect |
|---------------------------------|---------------|
| `user.created` / `user.updated`  | Upsert row in `users` (by `clerkUserId`). |
| `organization.created` / `organization.updated` | Upsert row in `organizations` (by `clerkOrgId`). |
| `organization.deleted`           | Delete org and all org-scoped data in Convex (projects, integrations, audit logs, memberships, etc.). |
| `organizationMembership.created` / `updated` | Upsert row in `memberships` (org + user resolved by Clerk ids). |
| `organizationMembership.deleted` | Remove the membership row in Convex. |

Roles from Clerk (e.g. `admin`, `member`, `org:admin`) are mapped to DevFlow’s roles: owner, admin, manager, member, viewer.

---

## Troubleshooting

- **Orgs in Clerk but dashboard says "No organization"**  
  - Click **Sync from Clerk** on the dashboard (when you see "No organization").  
  - Ensure **`CLERK_SECRET_KEY`** is set in Convex (Clerk Dashboard → API Keys → Secret key, starts with `sk_`).  
  - After a successful sync, refresh; your orgs should appear in the switcher.

- **Org created in Clerk but not in DevFlow (and webhook is set up)**  
  - Confirm the webhook endpoint URL is correct and Convex is deployed.  
  - In Clerk, open the webhook and check **Recent deliveries** for failures.  
  - Ensure `CLERK_WEBHOOK_SECRET` in Convex matches the endpoint’s **Signing secret** in Clerk.

- **“No organization” in the app**  
  - Ensure the signed-in user has a membership in at least one org in Clerk (and that `organizationMembership.created` was delivered successfully).  
  - Check Convex **Data** for rows in `organizations` and `memberships` for your user.

- **Delete organization doesn’t remove the org from the dashboard**  
  Deleting is done in **Clerk** (Organization profile → General → Delete organization). For the org to disappear from DevFlow, the **Clerk webhook** must be configured and subscribed to **`organization.deleted`**, and Convex must have **`CLERK_WEBHOOK_SECRET`** set for that deployment. If the webhook isn’t set up (or fails), Clerk deletes the org but Convex still has it, so the dashboard keeps showing it. Fix: add the webhook in Clerk (see step 3 above), set `CLERK_WEBHOOK_SECRET` in Convex, and for production use the production Convex URL and production Clerk app.

- **Production**  
  Use a separate Clerk webhook endpoint for production (pointing at your production Convex URL) and set `CLERK_WEBHOOK_SECRET` in the production Convex deployment to that endpoint’s signing secret.
