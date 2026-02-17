"use client";

import { useState } from "react";
import Link from "next/link";

const CONVEX_CLOUD = ".convex.cloud";
const CONVEX_SITE = ".convex.site";

function useSetupUrls() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ??
    (typeof window !== "undefined" ? window.location?.origin ?? "" : "");
  const convexHttpBase =
    convexUrl && convexUrl.includes(CONVEX_CLOUD)
      ? convexUrl.replace(CONVEX_CLOUD, CONVEX_SITE)
      : convexUrl.replace(/\.convex\.cloud\/?$/, CONVEX_SITE);

  return {
    appUrl: appUrl || "https://your-app.vercel.app",
    convexUrl: convexUrl || "https://xxx.convex.cloud",
    convexHttpBase: convexHttpBase || "https://xxx.convex.site",
    clerkWebhookUrl: convexHttpBase ? `${convexHttpBase}/webhooks/clerk` : "",
    githubCallbackUrl: convexHttpBase ? `${convexHttpBase}/github/callback` : "",
    githubWebhookUrl: convexHttpBase ? `${convexHttpBase}/webhooks/github` : "",
  };
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!value}
      className="border-border bg-muted/50 hover:bg-muted rounded px-2 py-1 text-xs font-medium disabled:opacity-50"
      title="Copy"
    >
      {copied ? "Copied" : label ?? "Copy"}
    </button>
  );
}

function UrlRow({
  name,
  value,
  description,
}: {
  name: string;
  value: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-medium">{name}</span>
        <CopyButton value={value} />
      </div>
      <code className="bg-muted/50 border-border break-all rounded border px-2 py-1.5 text-xs">
        {value || "—"}
      </code>
      {description && (
        <p className="text-muted-foreground text-xs">{description}</p>
      )}
    </div>
  );
}

function Section({
  title,
  children,
  link,
  linkLabel,
}: {
  title: string;
  children: React.ReactNode;
  link?: string;
  linkLabel?: string;
}) {
  return (
    <section className="border-border space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {link && linkLabel && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary text-xs hover:underline"
          >
            {linkLabel} →
          </a>
        )}
      </div>
      {children}
    </section>
  );
}

export default function SetupPage() {
  const urls = useSetupUrls();

  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Integration setup</h1>
          <p className="text-muted-foreground text-sm">
            URLs, endpoints, and env vars for Convex, Clerk, and GitHub. Copy from here and set them in each dashboard so you don’t have to switch between apps.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="text-muted-foreground hover:text-foreground text-sm"
        >
          ← Back to dashboard
        </Link>
      </div>

      <Section title="Your base URLs" link="" linkLabel="">
        <div className="grid gap-4 sm:grid-cols-2">
          <UrlRow
            name="App URL"
            value={urls.appUrl}
            description="Use in Convex (NEXT_PUBLIC_APP_URL) and for redirects."
          />
          <UrlRow
            name="Convex deployment URL"
            value={urls.convexUrl}
            description="Already in NEXT_PUBLIC_CONVEX_URL; use in Vercel env."
          />
          <UrlRow
            name="Convex HTTP base"
            value={urls.convexHttpBase}
            description="Base for webhooks and callbacks below. Paste in Clerk and GitHub."
          />
        </div>
      </Section>

      <Section
        title="Convex endpoints (paste these in Clerk and GitHub)"
        link=""
        linkLabel=""
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <UrlRow
            name="Clerk webhook URL"
            value={urls.clerkWebhookUrl}
            description="Clerk Dashboard → Webhooks → Endpoint URL."
          />
          <UrlRow
            name="GitHub App callback URL"
            value={urls.githubCallbackUrl}
            description="GitHub App → Callback URL (installation flow)."
          />
          <UrlRow
            name="GitHub webhook URL"
            value={urls.githubWebhookUrl}
            description="GitHub App → Webhook URL (for push/PR events)."
          />
        </div>
      </Section>

      <Section
        title="Set in Convex Dashboard"
        link="https://dashboard.convex.dev"
        linkLabel="Open Convex"
      >
        <p className="text-muted-foreground text-xs">
          Your project → your deployment → Settings → Environment Variables (and Secrets).
        </p>
        <ul className="space-y-2 text-sm">
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              CLERK_JWT_ISSUER_DOMAIN
            </code>
            <span className="text-muted-foreground text-xs">
              Clerk JWT template Issuer URL (no trailing slash). Get from Clerk → JWT Templates → convex.
            </span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              NEXT_PUBLIC_APP_URL
            </code>
            <CopyButton value={urls.appUrl} />
            <span className="text-muted-foreground text-xs">Same as App URL above.</span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              CLERK_WEBHOOK_SECRET
            </code>
            <span className="text-muted-foreground text-xs">
              Secret. From Clerk → Webhooks → your endpoint → Signing secret.
            </span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              CLERK_SECRET_KEY
            </code>
            <span className="text-muted-foreground text-xs">
              Optional; for “Sync from Clerk.” From Clerk → API Keys → Secret key.
            </span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              GITHUB_APP_SLUG
            </code>
            <span className="text-muted-foreground text-xs">
              Your GitHub App slug (e.g. from github.com/apps/your-slug).
            </span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <code className="bg-muted/50 rounded px-1.5 py-0.5 text-xs">
              GITHUB_WEBHOOK_SECRET
            </code>
            <span className="text-muted-foreground text-xs">
              Secret. From GitHub App → Webhook → Secret (same value in both).
            </span>
          </li>
        </ul>
      </Section>

      <Section
        title="Set in Clerk Dashboard"
        link="https://dashboard.clerk.com"
        linkLabel="Open Clerk"
      >
        <p className="text-muted-foreground text-xs">
          Your application → Webhooks → Add endpoint (or edit). Use the Clerk webhook URL above.
        </p>
        <ul className="space-y-1 text-sm">
          <li>Endpoint URL: use <strong>Clerk webhook URL</strong> from above (Copy).</li>
          <li>Subscribe to: organization.*, user.*, organizationMembership.*.</li>
          <li>After saving, copy the Signing secret → Convex <code className="bg-muted/50 rounded px-1 text-xs">CLERK_WEBHOOK_SECRET</code>.</li>
        </ul>
        <p className="text-muted-foreground text-xs">
          JWT template: create one from the Convex preset, name it exactly <code className="rounded bg-muted/50 px-1">convex</code>, copy Issuer → Convex <code className="rounded bg-muted/50 px-1">CLERK_JWT_ISSUER_DOMAIN</code>.
        </p>
      </Section>

      <Section
        title="Set in GitHub App"
        link="https://github.com/settings/apps"
        linkLabel="GitHub Apps"
      >
        <p className="text-muted-foreground text-xs">
          Your app → General: Callback URL and Webhook. Use the URLs from above.
        </p>
        <ul className="space-y-1 text-sm">
          <li>Callback URL: use <strong>GitHub App callback URL</strong> (install flow).</li>
          <li>Webhook URL: use <strong>GitHub webhook URL</strong>. Webhook secret → Convex <code className="rounded bg-muted/50 px-1 text-xs">GITHUB_WEBHOOK_SECRET</code>.</li>
          <li>Subscribe to events: Pull requests, Push (and optionally Repository).</li>
        </ul>
      </Section>

      <p className="text-muted-foreground text-xs">
        Full step-by-step guides: <code>docs/GETTING_STARTED.md</code>, <code>docs/CLERK_ORGANIZATIONS.md</code>, <code>docs/GITHUB_ANALYTICS_SETUP.md</code> (in the repo).
      </p>
    </div>
  );
}
