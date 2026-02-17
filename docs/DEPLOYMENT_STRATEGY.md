# Production Deployment Strategy — Vercel + Convex

Design for deploying DevFlow with clear **environment separation** (dev, staging, production) and **secrets management** across Vercel (frontend) and Convex (backend).

---

## 1. Goals

- **Environments:** Development (local + Convex dev), Preview (PR/branch deploys), Production (main/release).
- **No cross-env leakage:** Each Vercel environment talks only to its paired Convex deployment and Clerk instance.
- **Secrets:** Centralize where each secret lives; no secrets in repo; rotation path documented.
- **Reproducible:** New engineers and CI can deploy previews and production using the same pattern.

---

## 2. Environment Model

| Environment | Vercel | Convex | Clerk | Use |
|-------------|--------|--------|--------|-----|
| **Development** | Local (`next dev`) or Vercel “Development” (optional) | Convex **dev** deployment | Clerk dev instance (or shared dev) | Local development, feature work. |
| **Preview** | Vercel **Preview** (branch/PR deploys) | Convex **dev** or a dedicated **preview** deployment | Clerk dev (or preview) | QA, stakeholder previews. |
| **Production** | Vercel **Production** (main branch) | Convex **production** deployment | Clerk production | Live users. |

**Recommendation:** Use **two Convex deployments** (dev + prod). Previews use the **dev** Convex deployment and dev Clerk so preview URLs don’t touch production data. Optionally add a third Convex “preview” deployment if you need isolated preview data.

---

## 3. Vercel Setup

### 3.1 Project and Git

- One Vercel project per app (e.g. `devflow-dashboard`).
- Connect the Git repo; Production = deploys from `main` (or your default branch); Preview = deploys from other branches and PRs.

### 3.2 Environment variables (by environment)

Set these in Vercel **Project → Settings → Environment Variables**. Assign each variable to the right **Environment** (Production, Preview, Development).

| Variable | Description | Production | Preview | Development |
|----------|-------------|------------|---------|-------------|
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment URL (frontend connects here) | Prod Convex URL | Dev Convex URL | Dev Convex URL |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key | Prod key | Dev key | Dev key |
| `CLERK_SECRET_KEY` | Clerk secret key (server-side) | Prod key | Dev key | Dev key |
| `NEXT_PUBLIC_APP_URL` | Canonical app URL (for redirects, links) | `https://app.yourdomain.com` | Preview URL or dev | `http://localhost:3000` |

**NEXT_PUBLIC_APP_URL:** Production = your real app domain. Preview = can use Vercel’s auto URL (`https://devflow-xxx.vercel.app`) or a custom preview domain. Development = localhost.

- **Where to get Convex URL:** Convex Dashboard → your deployment → Settings → URL (e.g. `https://xxx.convex.cloud`).
- **Clerk:** Create separate Clerk applications for “Development” and “Production” (or use Clerk’s instance per env); use the matching keys per Vercel environment.

### 3.3 Build and deploy

- **Framework:** Next.js (Vercel auto-detects).
- **Build command:** `next build` (default).
- **Output:** Next.js standalone or default; no need to change unless you use a custom server.
- **Root directory:** Repo root (or set if monorepo).

Preview deployments get a unique URL per branch/PR; Production uses the production domain (e.g. custom domain attached in Vercel).

---

## 4. Convex Setup

### 4.1 Deployments

- **Dev deployment:** Created with `npx convex dev`; used for local development and (recommended) Preview.
- **Production deployment:** Create in Convex Dashboard (e.g. “Production”) and deploy with `npx convex deploy` (or CI).

Convex CLI is linked to a project; you can have two deployments (dev + prod) under one project. Use `npx convex deploy --cmd 'npx convex deploy --prod'` or the Convex Dashboard to target production.

### 4.2 Environment variables and secrets (per deployment)

In **Convex Dashboard → your deployment → Settings → Environment Variables**, set variables **per deployment**. Dev and Production must have their **own** values.

| Variable | Description | Used by | Dev | Prod |
|----------|-------------|--------|-----|------|
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk JWT issuer (e.g. `https://xxx.clerk.accounts.dev`) | `auth.config.ts` | Dev Clerk issuer | Prod Clerk issuer |
| `GITHUB_WEBHOOK_SECRET` | GitHub webhook secret (from GitHub App or repo webhook) | Webhook signature verification | Dev app secret | Prod app secret |
| `NEXT_PUBLIC_APP_URL` | App URL for OAuth redirects (e.g. GitHub callback) | `http.ts` redirect | `http://localhost:3000` or preview URL | `https://app.yourdomain.com` |
| `GITHUB_APP_SLUG` | GitHub App slug (if used for install URL) | Integrations (install flow) | Dev app slug | Prod app slug |

**Important:** Convex **secrets** (sensitive values) can be set via Dashboard or `npx convex env set GITHUB_WEBHOOK_SECRET <value> --prod`. Use “Environment Variables” for non-secret config and “Secrets” for webhook secret and any tokens.

- **CLERK_JWT_ISSUER_DOMAIN:** From Clerk Dashboard → JWT Templates → “convex” template; use the issuer domain that will appear in the JWT (e.g. your Clerk Frontend API domain).
- **GITHUB_WEBHOOK_SECRET:** From GitHub App (or repo webhook) settings; must match the secret GitHub uses to sign payloads sent to your Convex HTTP endpoint.

### 4.3 HTTP actions and webhook URL

- Convex exposes HTTP endpoints per deployment, e.g. `https://<deployment>.convex.site/webhooks/github`.
- **Production webhook:** In GitHub (App or repo), set the Production webhook URL to your **production** Convex HTTP URL. Use the **production** Convex deployment’s `GITHUB_WEBHOOK_SECRET`.
- **Dev/testing:** Use a separate GitHub App or webhook with the **dev** Convex URL and dev secret so local/preview don’t receive production events.

---

## 5. Secrets Management — Summary

| Secret / config | Where it lives | Who sets it | Rotation |
|-----------------|----------------|-------------|----------|
| Clerk publishable/secret keys | Vercel env vars (per env) | Vercel Dashboard | Rotate in Clerk; update Vercel and redeploy. |
| Convex deployment URL | Vercel `NEXT_PUBLIC_CONVEX_URL` | Vercel Dashboard | Only if you create a new Convex deployment. |
| Clerk JWT issuer | Convex env (per deployment) | Convex Dashboard | When Clerk issuer changes (e.g. domain change). |
| GitHub webhook secret | Convex env/secrets (per deployment) | Convex Dashboard or CLI | Rotate in GitHub; update Convex and redeploy. |
| GitHub App slug / install URL | Convex env | Convex Dashboard | When you create a new GitHub App. |
| `NEXT_PUBLIC_APP_URL` | Vercel + Convex (redirects) | Both dashboards | When app domain or preview URL changes. |

**Rules:**

- **Never** commit `.env` or `.env.local` with real secrets. Use `.env.example` (repo root) as a reference for variable names only; copy to `.env.local` and fill in locally.
- **Vercel:** All env vars are per environment (Production / Preview / Development); keep Production vars only in Production when possible.
- **Convex:** Each deployment has its own env; dev and prod must not share the same webhook secret or Clerk issuer.

---

## 6. Branch → Environment Mapping

| Branch / trigger | Vercel environment | Convex deployment | Clerk |
|------------------|--------------------|--------------------|-------|
| `main` (push or merge) | Production | Production | Production |
| Other branches / PRs | Preview | Dev (recommended) | Dev |
| Local `next dev` | Development | Dev (`npx convex dev`) | Dev |

Preview builds use **dev** Convex and **dev** Clerk so that:
- Production data and users are not affected.
- Webhooks and auth are consistent (one dev GitHub App → dev Convex → dev webhook secret).

---

## 7. CI/CD (Optional)

- **Vercel:** Git integration already deploys on push; no extra CI needed for build/deploy unless you want gates (e.g. run tests before deploy).
- **Convex:** 
  - **Dev:** `npx convex dev` from a developer machine or a CI job that runs on non-main branches.
  - **Prod:** Run `npx convex deploy --prod` (or your project’s prod deploy command) from CI on `main` after tests pass. Store Convex deploy key (or use Convex Dashboard’s “Deploy key”) in CI secrets.
- **Order:** Deploy Convex production first, then Vercel production, so the frontend never points at an old backend. Or deploy both from CI in sequence.

---

## 8. Pre-production Checklist

- [ ] **Vercel:** Production env vars set (`NEXT_PUBLIC_CONVEX_URL`, Clerk keys, `NEXT_PUBLIC_APP_URL`).
- [ ] **Convex production:** Env vars and secrets set (`CLERK_JWT_ISSUER_DOMAIN`, `GITHUB_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`, `GITHUB_APP_SLUG` if used).
- [ ] **Clerk production:** Application created; JWT template “convex” configured; issuer domain matches `CLERK_JWT_ISSUER_DOMAIN` in Convex prod.
- [ ] **GitHub:** Production webhook URL points at production Convex HTTP URL; webhook secret matches Convex prod.
- [ ] **Custom domain:** Vercel production domain (e.g. `app.yourdomain.com`) configured and `NEXT_PUBLIC_APP_URL` set to that URL in both Vercel and Convex prod.
- [ ] **No dev secrets in prod:** Confirm production Convex and Vercel use production Clerk and production GitHub webhook secret.

---

## 9. Runbooks (Short)

**Rotate GitHub webhook secret:** Generate new secret in GitHub; set in Convex production env; redeploy Convex (or wait for next deploy). No Vercel change.

**Rotate Clerk keys:** New keys in Clerk; update Vercel env vars for the affected environment; redeploy. Update Convex only if issuer domain changes (then set new `CLERK_JWT_ISSUER_DOMAIN` and redeploy Convex).

**Add a new environment (e.g. staging):** Create a new Convex deployment (e.g. “Staging”), a new Clerk application (or use dev), and a new Vercel environment (e.g. “Staging” with branch `staging`). Set all variables for that environment; point webhooks and callbacks to the staging Convex URL.

---

## 10. Summary

| Concern | Approach |
|---------|----------|
| **Environments** | Vercel: Production (main), Preview (branches), Development (local). Convex: dev + production deployments. |
| **Pairing** | Production Vercel → Production Convex + Production Clerk. Preview/Dev → Dev Convex + Dev Clerk. |
| **Secrets** | Vercel: frontend and server Clerk keys, Convex URL, app URL. Convex: Clerk issuer, GitHub webhook secret, app URL, app slug. |
| **Webhooks** | Production GitHub webhook → Production Convex URL and prod secret. Dev webhook → Dev Convex and dev secret. |
| **Deploy** | Vercel via Git; Convex via `npx convex deploy --prod` (CI or manual). Prefer deploying Convex before Vercel for prod. |

This keeps production isolated, avoids secret leakage between environments, and gives a clear path for rotation and new environments.
