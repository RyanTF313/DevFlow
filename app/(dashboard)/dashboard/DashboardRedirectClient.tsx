"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";

export function DashboardRedirectClient() {
  const orgs = useQuery(api.organizations.listMyOrgs);
  const router = useRouter();
  const searchParams = useSearchParams();
  const syncFromClerk = useAction(api.syncFromClerk.syncMyOrganizationsFromClerk);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const githubConnected = searchParams?.get("github_connected") === "1";
  const githubError = searchParams?.get("github_error");

  // After GitHub install: if single org, send to that org's integrations page
  useEffect(() => {
    if (githubConnected && orgs?.length === 1 && orgs[0]?.slug) {
      router.replace(`/dashboard/${orgs[0].slug}/integrations?connected=1`);
      return;
    }
  }, [githubConnected, orgs, router]);

  // Only auto-redirect when there is exactly one org (and not handling github_connected)
  useEffect(() => {
    if (orgs === undefined || orgs.length !== 1 || githubConnected) return;
    const first = orgs[0];
    if (first?.slug) {
      router.replace(`/dashboard/${first.slug}`);
    }
  }, [orgs, router, githubConnected]);

  if (orgs === undefined) {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="text-muted-foreground">Loading…</div>
      </div>
    );
  }

  if (orgs.length === 0) {
    const handleSyncFromClerk = async () => {
      setSyncError(null);
      setSyncing(true);
      try {
        await syncFromClerk({});
      } catch (e) {
        setSyncError(e instanceof Error ? e.message : "Sync failed");
      } finally {
        setSyncing(false);
      }
    };

    return (
      <div className="grid min-h-screen place-items-center">
        <div className="text-center space-y-4 max-w-sm">
          <h1 className="text-xl font-semibold">No organization</h1>
          <p className="text-muted-foreground text-sm">
            Create an organization, sync from Clerk, or accept an invitation to get started.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleSyncFromClerk}
              disabled={syncing}
              className="border-border bg-background hover:bg-muted inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {syncing ? "Syncing…" : "Sync from Clerk"}
            </button>
            <Link
              href="/dashboard/create-organization"
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium"
            >
              Create organization
            </Link>
            <Link
              href="/dashboard/setup"
              className="border-border bg-background hover:bg-muted inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium"
            >
              Integration setup (URLs & keys)
            </Link>
          </div>
          {syncError && (
            <p className="text-red-600 text-sm">{syncError}</p>
          )}
        </div>
      </div>
    );
  }

  // Multiple orgs: show list so user can choose
  return (
    <div className="grid min-h-screen place-items-center">
      <div className="text-center space-y-4 w-full max-w-md px-4">
        {githubError && (
          <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
            GitHub: {decodeURIComponent(githubError)}
          </p>
        )}
        {githubConnected && !githubError && (
          <p className="bg-green-500/10 text-green-700 dark:text-green-400 rounded-md px-3 py-2 text-sm">
            GitHub connected. Pick an organization, then go to Integrations (or Projects to add repos).
          </p>
        )}
        <h1 className="text-xl font-semibold">Choose organization</h1>
        <p className="text-muted-foreground text-sm">
          Select an organization to continue.
        </p>
        <ul className="flex flex-col gap-2">
          {orgs.map(
            (org) =>
              org && (
                <li key={org._id}>
                  <Link
                    href={`/dashboard/${org.slug}`}
                    className="border-border bg-background hover:bg-muted flex items-center gap-3 rounded-lg border p-4 text-left transition-colors"
                  >
                    {org.imageUrl ? (
                      <img
                        src={org.imageUrl}
                        alt=""
                        className="h-10 w-10 rounded-full object-cover"
                      />
                    ) : (
                      <span className="bg-muted flex h-10 w-10 items-center justify-center rounded-full text-sm font-medium">
                        {org.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <span className="font-medium">{org.name}</span>
                  </Link>
                </li>
              )
          )}
        </ul>
        <div className="flex flex-wrap items-center justify-center gap-4 text-sm">
          <Link
            href="/dashboard/create-organization"
            className="text-muted-foreground hover:text-foreground"
          >
            Create another organization
          </Link>
          <Link
            href="/dashboard/setup"
            className="text-muted-foreground hover:text-foreground"
          >
            Integration setup
          </Link>
        </div>
      </div>
    </div>
  );
}
