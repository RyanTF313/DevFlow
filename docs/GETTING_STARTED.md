# DevFlow: Run Locally (First Time) & Deploy on Vercel

Single guide: **Part I** is running the app locally for the first time; **Part II** is deploying to Vercel (and Convex + Clerk production).

---

# Part I — Run locally (first time)

## Prerequisites

- **Node.js** 18+ (LTS recommended)
- **npm** (or pnpm)
- **Git** (for Part II; optional for local-only)

Create accounts (free tiers are fine):

- [Convex](https://convex.dev) — backend
- [Clerk](https://clerk.com) — auth

---

## Step 1 — Install dependencies

In the **project root** (folder that contains `package.json` and `convex/`):

```bash
npm install
```

---

## Step 2 — Create Convex project and get the dev URL

1. In the project root, run:

   ```bash
   npx convex dev
   ```

2. When prompted:
   - **Log in** to Convex (browser or CLI).
   - **Create a new project** (or choose an existing one) and name it (e.g. `devflow`).
   - Convex creates a **dev** deployment and pushes your schema and functions.

3. Leave this terminal running. In the Convex Dashboard (or in the `convex dev` output), copy your **deployment URL**. It looks like:
   `https://something-123.convex.cloud`

4. You’ll paste this URL into `.env.local` in Step 4.

---

## Step 3 — Create a Clerk application (development)

1. Go to [Clerk Dashboard](https://dashboard.clerk.com) → **Create application**.
2. Name it (e.g. “DevFlow Dev”) and choose sign-in options (Email, Google, etc.). Finish creation.
3. In the app → **API Keys**: copy:
   - **Publishable key** (starts with `pk_test_` or `pk_live_`)
   - **Secret key** (starts with `sk_test_` or `sk_live_`)
   You’ll add these to `.env.local` in Step 4.

4. **JWT template for Convex** (required so Convex can verify Clerk tokens):
   - Go to **JWT Templates** → **New template** → choose the **Convex** preset.
   - Set the **name** to exactly: `convex` (do not rename).
   - Save. Copy the **Issuer** URL shown (e.g. `https://your-app.clerk.accounts.dev`). You’ll add this to the **Convex** dashboard in Step 5.

---

## Step 4 — Local environment variables

1. In the project root, copy the example env file:

   ```bash
   cp .env.example .env.local
   ```

2. Open `.env.local` and set:

   | Variable | Value |
   |----------|--------|
   | `NEXT_PUBLIC_CONVEX_URL` | The Convex deployment URL from Step 2 (e.g. `https://xxx.convex.cloud`) |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key from Step 3 |
   | `CLERK_SECRET_KEY` | Clerk secret key from Step 3 |
   | `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` |

3. Save the file. Do not commit `.env.local`.

---

## Step 5 — Convex environment variables (dev deployment)

1. Open [Convex Dashboard](https://dashboard.convex.dev) → select your project → select the **dev** deployment.
2. Go to **Settings** → **Environment Variables**.
3. Add:

   | Name | Value |
   |------|--------|
   | `CLERK_JWT_ISSUER_DOMAIN` | The Clerk JWT **Issuer** URL from Step 3 (e.g. `https://your-app.clerk.accounts.dev`) — no trailing slash |
   | `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` |

4. Save. No need to redeploy; Convex uses these on the next request.

---

## Step 6 — Run the Next.js app

1. Open a **second terminal** in the project root.
2. Run:

   ```bash
   npm run dev
   ```

3. In the browser go to **http://localhost:3000**.

You should see the app. Sign up / sign in with Clerk; the app will talk to your Convex dev deployment.

**Summary for local dev:**

- **Terminal 1:** `npx convex dev` (keep running)
- **Terminal 2:** `npm run dev` (keep running)
- **App:** http://localhost:3000

Optional: to use GitHub integration locally, see `docs/GITHUB_INTEGRATION.md` and set `GITHUB_WEBHOOK_SECRET` and `GITHUB_APP_SLUG` in the Convex dev deployment.

---

# Part II — Deploy on Vercel

These steps get DevFlow running on Vercel with a **production** Convex deployment and a **production** Clerk application. Preview (PR) deploys can use your existing **dev** Convex and **dev** Clerk.

---

## Step 1 — Push code to GitHub

1. Create a new repository on GitHub (if you don’t have one).
2. In the project root:

   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git push -u origin main
   ```

   Use your actual repo URL and branch name (e.g. `main` or `master`).

---

## Step 2 — Create a production Convex deployment

1. In [Convex Dashboard](https://dashboard.convex.dev), open your **project** (the same one you use for dev).
2. Go to **Settings** (project or deployment level) and find **Deployments** (or create a new deployment). Create a deployment named **Production** (or “prod”). Convex will give it a new URL (e.g. `https://your-prod-name.convex.cloud`).
3. Copy the **production deployment URL**; you’ll use it in Vercel and in Convex prod env vars.
---

## Step 3 — Deploy Convex to production

From your machine (or CI), in the **project root**:

```bash
npx convex deploy --prod
```

Use the same Convex project; the CLI will target the production deployment you created. Your schema and functions are now deployed to production.

---

## Step 4 — Create a production Clerk application

1. In [Clerk Dashboard](https://dashboard.clerk.com), create a **second** application (e.g. “DevFlow Production”) for production.
2. In that app:
   - **API Keys**: copy the **Publishable key** and **Secret key** (for production).
   - **JWT Templates**: create a template from the **Convex** preset, name it exactly `convex`, and copy the **Issuer** URL.

You’ll use:
- Publishable + Secret key → **Vercel** (Production env).
- Issuer URL → **Convex production** deployment env.

---

## Step 5 — Set Convex production environment variables

1. In Convex Dashboard, switch to the **production** deployment.
2. **Settings** → **Environment Variables** (and **Secrets** if you use GitHub webhooks).
3. Add for **this deployment**:

   | Name | Value |
   |------|--------|
   | `CLERK_JWT_ISSUER_DOMAIN` | Production Clerk JWT **Issuer** URL (from Step 4) |
   | `NEXT_PUBLIC_APP_URL` | Your production app URL (e.g. `https://your-app.vercel.app` or `https://app.yourdomain.com`) |

   If you use **GitHub** webhooks in production, add (as **Secrets**):
   - `GITHUB_WEBHOOK_SECRET` (same value as in your GitHub App / repo webhook for the **production** endpoint).
   - `GITHUB_APP_SLUG` (optional, if you use it in install URLs in `convex/integrations.ts`).

   If you use the **Clerk organization sync webhook** (org/member changes in Clerk → Convex), add:
   - `CLERK_WEBHOOK_SECRET` (Clerk Dashboard → Webhooks → your endpoint → Signing secret).
   - `CLERK_SECRET_KEY` (optional; required for the “Sync from Clerk” button in the app). Use **Secrets** for both.

Use **Secrets** for any webhook or API keys; use **Environment Variables** for non-secret values (e.g. `CLERK_JWT_ISSUER_DOMAIN`, `NEXT_PUBLIC_APP_URL`). See `docs/CLERK_ORGANIZATIONS.md` for Clerk webhook setup.

---

## Step 6 — Create the Vercel project and connect Git

1. Go to [Vercel](https://vercel.com) and sign in (e.g. with GitHub).
2. **Add New** → **Project**.
3. **Import** your GitHub repository (the one you pushed in Part II Step 1).
4. Vercel will detect Next.js. Keep:
   - **Framework Preset:** Next.js
   - **Root Directory:** leave blank (repo root).
   - **Build Command:** `next build` (default)
   - **Output Directory:** default

5. Do **not** deploy yet. Click **Environment Variables** (or go to Project → Settings → Environment Variables) and add the variables in Step 7 first.

---

## Step 7 — Set Vercel environment variables

In **Vercel** → your project → **Settings** → **Environment Variables**, add these and assign each to the right environment (Production, Preview, Development as needed).

**For Production** (required for first production deploy):

| Name | Value | Environment |
|------|--------|-------------|
| `NEXT_PUBLIC_CONVEX_URL` | **Production** Convex deployment URL (from Part II Step 2) | Production |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Production** Clerk publishable key | Production |
| `CLERK_SECRET_KEY` | **Production** Clerk secret key | Production |
| `NEXT_PUBLIC_APP_URL` | Your production URL, e.g. `https://your-app.vercel.app` (or custom domain later) | Production |

**For Preview** (optional but recommended for PR deploys):

| Name | Value | Environment |
|------|--------|-------------|
| `NEXT_PUBLIC_CONVEX_URL` | **Dev** Convex deployment URL | Preview |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Dev** Clerk publishable key | Preview |
| `CLERK_SECRET_KEY` | **Dev** Clerk secret key | Preview |
| `NEXT_PUBLIC_APP_URL` | Preview URL, e.g. `https://your-project-git-branch-xxx.vercel.app` or leave default | Preview |

You can add the same Preview vars to **Development** if you use Vercel’s “Development” env; for local dev you use `.env.local` instead.

Save all variables.

---

## Step 8 — Deploy on Vercel

1. In Vercel, go to the **Deployments** tab (or finish the “Import” flow).
2. Trigger a deploy:
   - **Deploy** from the project overview, or
   - Push to the branch that’s connected to Production (e.g. `main`): `git push origin main`
3. Wait for the build to finish. Vercel will show a URL like `https://your-project-xxx.vercel.app`.

---

## Step 9 — Set production URL everywhere (if you use a custom domain later)

1. In **Vercel** → Project → **Settings** → **Domains**: add your custom domain (e.g. `app.yourdomain.com`) if you use one.
2. Set **Production** env var `NEXT_PUBLIC_APP_URL` to that URL (e.g. `https://app.yourdomain.com`) in:
   - **Vercel** (Environment Variables)
   - **Convex** (production deployment → Settings → Environment Variables)
3. Redeploy the Vercel production deployment so the new `NEXT_PUBLIC_APP_URL` is used.

---

## Step 10 — (Optional) GitHub webhook for production

If you use the GitHub integration in production:

1. In Convex Dashboard → **production** deployment → **Settings** → **HTTP** (or similar), copy the base URL for HTTP actions (e.g. `https://your-prod-name.convex.site`).
2. In GitHub: your **App** or **repository** → Webhooks → Add webhook:
   - **Payload URL:** `https://your-prod-name.convex.site/webhooks/github` (or the path your `convex/http.ts` uses).
   - **Secret:** same value as `GITHUB_WEBHOOK_SECRET` in Convex production.
   - Choose events (e.g. push, pull_request) and save.

See `docs/GITHUB_INTEGRATION.md` and `docs/GITHUB_WEBHOOK_PIPELINE.md` for details.

---

## Step 11 — (Optional) Clerk webhook for production

If you use the Clerk → Convex webhook so that organization and membership changes in Clerk stay in sync with Convex:

1. In Convex Dashboard → **production** deployment → **Settings** → **HTTP**, copy the base URL (e.g. `https://your-prod-name.convex.site`).
2. In [Clerk Dashboard](https://dashboard.clerk.com) → your **production** application → **Webhooks** → **Add endpoint**:
   - **Endpoint URL:** `https://your-prod-name.convex.site/webhooks/clerk`
   - **Subscribe to:** `organization.created`, `organization.updated`, `organization.deleted`, `user.created`, `user.updated`, `organizationMembership.created`, `organizationMembership.updated`, `organizationMembership.deleted`
   - Save, then copy the **Signing secret** and set it in Convex production as **Secret** `CLERK_WEBHOOK_SECRET` (see Step 5).

See `docs/CLERK_ORGANIZATIONS.md` for full details.

---

## Part II summary

| Step | What you did |
|------|------------------|
| 1 | Pushed code to GitHub |
| 2 | Created production Convex deployment |
| 3 | Ran `npx convex deploy --prod` |
| 4 | Created production Clerk app and JWT template `convex` |
| 5 | Set Convex prod env vars (`CLERK_JWT_ISSUER_DOMAIN`, `NEXT_PUBLIC_APP_URL`; optional: GitHub/Clerk webhook secrets) |
| 6 | Created Vercel project and connected Git repo |
| 7 | Set Vercel env vars for Production (and optionally Preview) |
| 8 | Deployed (push to main or “Deploy” in Vercel) |
| 9 | (Optional) Custom domain and updated `NEXT_PUBLIC_APP_URL` in Vercel + Convex |
| 10 | (Optional) GitHub webhook pointing at production Convex URL |
| 11 | (Optional) Clerk webhook for org/member sync; set `CLERK_WEBHOOK_SECRET` in Convex prod |

**Useful links:**

- **Local run:** Part I (Steps 1–6).
- **Full deployment strategy:** `docs/DEPLOYMENT_STRATEGY.md`
- **Clerk + Convex auth:** `docs/CLERK_CONVEX_AUTH.md`

---

# Troubleshooting

## "No auth provider found matching the given token" (production)

This Convex error means the JWT your **production** frontend sends has an **issuer** (`iss`) that doesn’t match the auth provider configured in your **production** Convex deployment. Convex only accepts tokens whose issuer exactly matches `CLERK_JWT_ISSUER_DOMAIN`.

**Fix:**

1. **Get the production Clerk issuer**
   - Open [Clerk Dashboard](https://dashboard.clerk.com) → your **production** application (the one whose publishable key is set in Vercel Production).
   - Go to **JWT Templates** → open the template named exactly **`convex`**.
   - Copy the **Issuer** URL (e.g. `https://your-prod-app.clerk.accounts.dev`). Use **no trailing slash**.

2. **Set it in Convex production**
   - Open [Convex Dashboard](https://dashboard.convex.dev) → your project → switch to the **production** deployment.
   - Go to **Settings** → **Environment Variables**.
   - Set **`CLERK_JWT_ISSUER_DOMAIN`** to that exact Issuer URL (same as in step 1).

3. **Common mistakes**
   - Using the **dev** Clerk issuer in Convex production (or the other way around). Dev and production Clerk apps have different issuers; each Convex deployment must use the matching Clerk app’s issuer.
   - Trailing slash: use `https://xxx.clerk.accounts.dev` not `https://xxx.clerk.accounts.dev/`.
   - Typo or wrong Clerk app: confirm you’re in the Clerk app that matches the publishable key used by your Vercel Production env.

4. **Redeploy**
   - Convex uses env vars on the next request; no redeploy needed for Convex.
   - If you changed Vercel env vars (e.g. wrong Clerk key), redeploy the Vercel production deployment.

After fixing, reload the production app and sign in again; the token’s issuer will then match and Convex will accept it.
