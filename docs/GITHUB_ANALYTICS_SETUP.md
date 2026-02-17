# How to add GitHub integrations for the Analytics tab

To see PRs, commits, and other metrics in the **Analytics** tab, you need to:

1. **Create a GitHub App** and configure its callback and webhook URLs.
2. **Set Convex environment variables** so the app can build the “Connect GitHub” link and receive webhooks.
3. **Connect GitHub** in the app (Integrations page) and **add projects** (repos) on the Projects page.
4. **Configure the GitHub webhook** so events (push, pull_request, etc.) are sent to Convex.

After that, events flow into Convex, get aggregated, and the Analytics tab shows metrics for the selected date range and projects.

---

## Step 1 — Create a GitHub App

1. Go to [GitHub](https://github.com) → **Settings** (your profile or org) → **Developer settings** → **GitHub Apps** → **New GitHub App** (or use an existing app).
2. Set:
   - **Name:** e.g. `DevFlow` (or your app name).
   - **Homepage URL:** your app URL (e.g. `https://your-app.vercel.app` or `http://localhost:3000`).
   - **Callback URL:** your **Convex HTTP base URL** + `/github/callback`.  
     Get the Convex URL from [Convex Dashboard](https://dashboard.convex.dev) → your project → your deployment → **Settings** → **HTTP**. It looks like `https://xxxx.convex.site`. So **Callback URL** = `https://xxxx.convex.site/github/callback`.
   - **Setup URL (optional):** same as Callback URL or leave blank.
3. Under **Permissions & events**:
   - **Repository permissions:** at least **Metadata** (read), **Pull requests** (read), **Contents** (read if you need file info).
   - **Subscribe to events:** **Pull request**, **Push**, **Repository** (optional). These are what the Analytics pipeline uses.
4. Choose **Only on this account** or **Any account** (where the app can be installed).
5. Create the app. You’ll get:
   - **App ID** (number).
   - **Client ID** (for OAuth; we use the installation flow, but keep it).
   - **Generate a private key** — download the `.pem` file (you’ll need it if you add repo listing later; for “Connect GitHub” + webhooks you mainly need the **slug** and webhook secret).

6. Note the app’s **slug**: in the app’s URL, e.g. `https://github.com/apps/my-devflow-app` → slug is `my-devflow-app`. You’ll set this as `GITHUB_APP_SLUG` in Convex.

---

## Step 2 — Set Convex environment variables

In [Convex Dashboard](https://dashboard.convex.dev) → your project → **the deployment you use** (e.g. dev or production) → **Settings** → **Environment Variables** (and **Secrets** for the webhook):

| Name | Value | Notes |
|------|--------|--------|
| `GITHUB_APP_SLUG` | Your GitHub App slug (e.g. `my-devflow-app`) | Required for the “Connect GitHub” install URL. |
| `NEXT_PUBLIC_APP_URL` | Your app URL (e.g. `https://your-app.vercel.app` or `http://localhost:3000`) | Used by the callback to redirect after install. |
| `GITHUB_WEBHOOK_SECRET` | Webhook signing secret from the GitHub App | Create the webhook in Step 4 first, then paste the secret here (as a **Secret**). |

If you use different Convex deployments for dev and production, set these per deployment (and use the matching Convex HTTP URL in the GitHub App callback and webhook).

---

## Step 3 — Connect GitHub and add projects in the app

1. **Connect GitHub**
   - Sign in to the app, open an organization, go to **Integrations** (sidebar).
   - Click **Connect GitHub**. You’re sent to GitHub to install the app on an account or org; choose repos (or all).
   - After installing, you’re redirected back to the app; the new integration appears on the Integrations page.

2. **Add projects (repos)**
   - Go to **Projects** (sidebar).
   - Click **New project**. Choose the **integration** you just added, then:
     - **Name:** any label (e.g. repo name).
     - **Slug:** URL-safe id (e.g. `my-repo`).
     - **External ID:** the repo’s full name, e.g. `owner/repo` (must match the GitHub repo exactly).
   - Create the project. Repeat for each repo you want in Analytics.

The Analytics tab filters by project; only projects you add here will appear in the project filter and in aggregated metrics.

---

## Step 4 — Configure the GitHub webhook (so events reach Convex)

Without the webhook, Convex never receives push/PR events, so Analytics stays empty.

1. In your **GitHub App** → **General** → scroll to **Webhook**.
   - **Webhook URL:** Convex HTTP base URL + `/webhooks/github`, e.g. `https://xxxx.convex.site/webhooks/github`.
   - **Webhook secret:** Generate a random string (or use “Generate”) and **copy it**. Paste the same value into Convex as **Secret** `GITHUB_WEBHOOK_SECRET` (Step 2).
   - **Events:** at least **Pull requests**, **Pushes**, and optionally **Repository**.
   - Save.

2. If the app is **only** installed on some repos, ensure those repos have the app installed (or use “All repositories” when installing).

After saving, GitHub will send events to Convex. The pipeline ingests them, resolves the integration and project (by `installation_id` and repo `full_name`), and writes to `repoEvents`. Background jobs aggregate into the metrics the Analytics tab reads.

---

## Summary

| Step | What you did |
|------|------------------|
| 1 | Created a GitHub App; set Callback URL to `https://<convex>.convex.site/github/callback`. |
| 2 | Set in Convex: `GITHUB_APP_SLUG`, `NEXT_PUBLIC_APP_URL`, `GITHUB_WEBHOOK_SECRET`. |
| 3 | In the app: **Integrations** → Connect GitHub; **Projects** → New project (integration + externalId = `owner/repo`). |
| 4 | In the GitHub App: Webhook URL = `https://<convex>.convex.site/webhooks/github`, subscribed to Push and Pull requests; same secret as `GITHUB_WEBHOOK_SECRET`. |

**Troubleshooting**

- **You weren’t redirected back to the app after installing the GitHub App**  
  The callback redirect uses **`NEXT_PUBLIC_APP_URL`** from the Convex deployment. It must match the URL you use to open the app (e.g. `https://your-app.vercel.app` in production, not `http://localhost:3000`). Set it in Convex → your deployment → Settings → Environment Variables. If it was wrong, fix it and try connecting again; you should then land on the Integrations page (or the dashboard with a “GitHub connected” message).

- **“Connect GitHub” goes to the wrong URL or fails**  
  Check `GITHUB_APP_SLUG` in Convex and that the GitHub App’s Callback URL is exactly `https://<your-convex-deployment>.convex.site/github/callback`.

- **Analytics stays empty**  
  Ensure (1) you added **projects** with the correct **External ID** (`owner/repo`), (2) the GitHub App **webhook** is configured and uses the same secret as `GITHUB_WEBHOOK_SECRET`, (3) the app is installed on the repos you added. You can push a commit or open a PR to generate events.

- **Production**  
  Use a separate GitHub App (or the same app with different callback/webhook URLs) for production. Point callback and webhook at your **production** Convex HTTP URL and set the three env vars in the **production** Convex deployment.

More detail: **[GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md)** (install flow, tokens), **[GITHUB_WEBHOOK_PIPELINE.md](GITHUB_WEBHOOK_PIPELINE.md)** (webhook ingestion and processing).
