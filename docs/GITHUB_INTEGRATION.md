# GitHub Integration: OAuth Flow, Token Storage, Security

Design for connecting an organization’s GitHub account to DevFlow Dashboard: installation flow, token handling, and security.

---

## 1. GitHub App vs OAuth App

| | GitHub App | OAuth App (user-based) |
|--|------------|-------------------------|
| **Scope** | Per-organization installation | Per-user authorization |
| **Token** | Short-lived installation token (1 hr), generated from app credentials | Long-lived user access token |
| **Webhooks** | Per installation, high rate limits | User-level, less ideal for org-wide events |
| **Best for** | B2B, “connect our company’s repos” | Single-user or personal tools |

**Choice: GitHub App.** Fits “organization’s repositories,” supports webhooks for PR/deploy events, and avoids storing long-lived user tokens. One installation per GitHub org; we map `installation_id` to one Convex org (or one row in `integrations` per Convex org).

---

## 2. End-to-End Flow

### 2.1 Prerequisites

- Create a [GitHub App](https://docs.github.com/en/apps/creating-github-apps) with:
  - **Callback URL:** `https://<your-domain>/api/integrations/github/callback` (Next.js) or Convex HTTP URL (see below).
  - **Setup URL:** Same as callback (or a dedicated “installed” page).
  - **Permissions:** Repository metadata (read), Contents (read if needed), Pull requests (read), Webhooks (if using events).
  - **Subscribe to events:** Pull request, push, repository (optional).
- Store in Convex env (Dashboard → Settings → Environment Variables):
  - `GITHUB_APP_ID` — App ID from GitHub (needed for generating installation tokens in actions).
  - `GITHUB_APP_PRIVATE_KEY` — PEM private key (full string, including `-----BEGIN ...-----`).
  - `GITHUB_APP_SLUG` — App’s URL slug (e.g. `my-devflow-app`); used in install URL `https://github.com/apps/{slug}/installations/new`.
  - `NEXT_PUBLIC_APP_URL` — Front-end origin for redirects (e.g. `https://app.devflow.io`). Used by the Convex HTTP callback to send the user back to the dashboard.
- In the GitHub App settings, set **Callback URL** to your Convex HTTP base URL plus `/github/callback`, e.g. `https://<deployment>.convex.site/github/callback` (see Convex Dashboard → HTTP actions for the exact URL).
- Optional: `GITHUB_APP_CLIENT_ID` / `GITHUB_APP_CLIENT_SECRET` only if you also use user OAuth; for the installation flow above they are not required.

### 2.2 Connect (Installation) Flow

1. **User clicks “Connect GitHub”** (manager+ in the org).
2. **Frontend** calls Convex mutation `integrations.getGitHubInstallUrl({ orgId })`. Mutation:
   - Enforces `INTEGRATIONS_CONNECT` (e.g. manager).
   - Inserts a row in `pendingGitHubInstalls` with a random `id` (used as `state`), `orgId`, `userId`, and `expiresAt` (e.g. 10 minutes).
   - Returns `{ installUrl }` where `installUrl` is `https://github.com/apps/{GITHUB_APP_SLUG}/installations/new?state={id}`.
3. **User is redirected** to `installUrl` (same tab or popup). On GitHub they choose which account/org to install the app on and which repos (or all).
4. **GitHub redirects** to our callback with query params: `installation_id`, `setup_action` (optional), `state`.
5. **Callback** (Convex HTTP action `GET /github/callback`):
   - Looks up `state` in `pendingGitHubInstalls`; verifies not expired.
   - Calls Convex **internal** mutation `integrations.completeGitHubInstall({ stateId, installationId, ... })`.
6. **Internal mutation**:
   - Re-checks that `userId` has permission for `orgId` (e.g. manager).
   - Ensures the same `installation_id` is not already linked to a different Convex org (optional product rule).
   - Upserts `integrations`: `orgId`, `provider: "github"`, `providerInstallationId: installationId`, `status: "active"`, optional metadata (e.g. `providerOrgName`; can be filled later via a GitHub API call with the installation token).
   - Writes audit log `integration.connected`.
   - Deletes the pending row and returns `orgSlug`; callback redirects to `{APP_URL}/dashboard/{orgSlug}/integrations?connected=1`.

**Idempotency:** Same `installation_id` for the same Convex org → update existing row (e.g. reinstall or change repos). Different Convex org claiming the same `installation_id` is a product decision (e.g. allow only one Convex org per installation and return a clear error).

### 2.3 Disconnect Flow

- User clicks “Disconnect”. Frontend calls mutation `integrations.disconnect({ orgId, provider: "github" })`.
- Mutation: require `INTEGRATIONS_CONNECT`, set integration `status: "revoked"` (or delete the row), audit log `integration.disconnected`. No need to call GitHub to uninstall; optional: call GitHub API to remove the installation.

---

## 3. Token Storage and Usage

### 3.1 What We Store

- **In Convex DB (`integrations`):** No tokens. Only `providerInstallationId` (GitHub `installation_id`), `status`, and optional metadata (e.g. `providerOrgName`). Schema already follows this.
- **In Convex environment (secrets):**
  - `GITHUB_APP_ID` — public identifier.
  - `GITHUB_APP_PRIVATE_KEY` — app’s private key (PEM). Used only in server-side code (Convex actions) to generate JWTs and request installation tokens.
  - `GITHUB_APP_STATE_SECRET` — for signing/verifying OAuth `state`.

### 3.2 Installation Access Tokens (Short-Lived)

- GitHub issues **installation access tokens** that expire in 1 hour.
- We do **not** store them. When we need to call the GitHub API (e.g. list repos, read PRs), a **Convex action**:
  1. Generates a **JWT** signed with `GITHUB_APP_PRIVATE_KEY` (exp ~10 minutes), using `GITHUB_APP_ID` as issuer.
  2. Calls `POST https://api.github.com/app/installations/{installation_id}/access_tokens` with that JWT in `Authorization: Bearer <jwt>`.
  3. Uses the returned `token` only inside that action (e.g. `GET /installation/repositories`) and never persists it.

So “token storage” = **app credentials in Convex env only**; installation tokens are **ephemeral and generated on demand**.

### 3.3 If You Later Use User OAuth

- If you ever need a **user** access token (e.g. for operations as the user), store it outside the Convex document store: e.g. Convex secret keyed by integration id, or an external vault (HashiCorp Vault, AWS Secrets Manager). Encrypt at rest; Convex actions fetch and use it only when calling GitHub. Still do not put raw tokens in `integrations` or any table.

---

## 4. Security Considerations

| Concern | Mitigation |
|--------|------------|
| **CSRF on callback** | `state` is signed and contains `orgId` + `userId`; verify signature and expiry before linking installation to org. |
| **Privilege escalation** | Callback and internal mutation both verify that the user has `INTEGRATIONS_CONNECT` (e.g. manager) for the org in `state`. |
| **Private key exposure** | `GITHUB_APP_PRIVATE_KEY` only in Convex env; never in client, logs, or DB. Use Convex Dashboard “Environment Variables” (mark secret). |
| **Installation token leakage** | Tokens are created inside Convex actions and used only for the duration of the request; never stored or logged. |
| **Audit** | Log `integration.connected` and `integration.disconnected` with `actorId`, `orgId`, and optional `metadata` (e.g. installation_id). No tokens or secrets in audit. |
| **Reinstall / takeover** | If the same `installation_id` is sent again (e.g. reinstall), update existing integration and optionally overwrite metadata. Decide whether one installation can be linked to only one Convex org and enforce in `completeGitHubInstall`. |

---

## 5. Repo Discovery and Linking to Projects

- **List repos:** Convex **action** `integrations.listGitHubRepos({ integrationId })` (or `orgId` + provider):
  - Resolve integration by id, check org and permission (e.g. via a small Convex helper or by passing `orgId` and checking in action).
  - Get installation token (as above) for that integration’s `providerInstallationId`.
  - Call `GET /user/installations/{installation_id}/repositories` or `GET /installation/repositories` (paginated).
  - Return `{ repos: { full_name, id, default_branch, ... }[] }` to the client.
- **Add as project:** Client calls existing mutation `projects.create({ orgId, integrationId, name, slug, externalId: repo.full_name, ... })`. Backend already validates that `integrationId` belongs to `orgId`.

---

## 6. Callback Hosting

**Implemented:** Convex HTTP action in `convex/http.ts` at `GET /github/callback`. It reads `state` and `installation_id` from the query, calls `internal.integrations.completeGitHubInstall`, then redirects to `{NEXT_PUBLIC_APP_URL}/dashboard/{orgSlug}/integrations?connected=1` (or to `/dashboard?github_error=...` on failure). State is validated via the `pendingGitHubInstalls` table (no signing secret required). Configure your GitHub App’s callback URL to this Convex HTTP URL (see Convex Dashboard → HTTP for the deployment URL).

---

## 7. Summary

| Item | Decision |
|------|----------|
| **Model** | GitHub App (per-org installation). |
| **Stored in DB** | Only `installation_id`, status, metadata; no tokens. |
| **Stored in env** | App ID, private key, state secret. |
| **Installation tokens** | Generated on demand in Convex actions; never stored. |
| **Connect flow** | Signed state (orgId + userId + exp) → redirect to GitHub → callback verifies state, calls internal mutation to upsert integration + audit. |
| **Repo list** | Action that gets installation token and calls GitHub API; returns repo list to client. |
| **Projects** | Client calls `projects.create` with `externalId: repo.full_name`; backend validates integration belongs to org. |

This keeps token handling minimal, SOC2-friendly, and scalable for thousands of teams.

---

## 8. Implementation Status

- **Done:** `pendingGitHubInstalls` table; `integrations.getGitHubInstallUrl`, `integrations.completeGitHubInstall` (internal), `integrations.listByOrg`, `integrations.disconnect`; Convex HTTP `GET /github/callback`; audit log on connect/disconnect.
- **Env required:** `GITHUB_APP_SLUG`, `NEXT_PUBLIC_APP_URL` (and for future repo listing: `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`).
- **To add:** Convex action to obtain a short-lived installation token and list repos (see “Repo discovery” above); frontend “Connect GitHub” button that calls `getGitHubInstallUrl` and redirects to `installUrl`.
