"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSlug } from "@/hooks/use-org-slug";
import { useSearchParams } from "next/navigation";

export default function IntegrationsPage() {
  const orgSlug = useOrgSlug();
  const searchParams = useSearchParams();
  const [showConnectedBanner, setShowConnectedBanner] = useState(false);
  const org = useQuery(
    api.organizations.getBySlug,
    orgSlug ? { slug: orgSlug } : "skip"
  );
  const integrations = useQuery(
    api.integrations.listByOrg,
    org?._id ? { orgId: org._id } : "skip"
  );
  const getGitHubInstallUrl = useMutation(api.integrations.getGitHubInstallUrl);
  const disconnect = useMutation(api.integrations.disconnect);

  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams?.get("connected") === "1") {
      setShowConnectedBanner(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [searchParams]);

  async function handleConnectGitHub() {
    if (!org?._id) return;
    setError(null);
    setConnecting(true);
    try {
      const { installUrl } = await getGitHubInstallUrl({ orgId: org._id });
      window.location.href = installUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to get install URL.");
      setConnecting(false);
    }
  }

  async function handleDisconnect(integrationId: Id<"integrations">) {
    if (!org?._id || !confirm("Disconnect this integration? Projects linked to it may stop syncing.")) return;
    try {
      await disconnect({ orgId: org._id, integrationId });
    } catch (err) {
      console.error(err);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Integrations</h1>
          <p className="text-muted-foreground text-sm">
            Connect GitHub (or GitLab) to sync repositories and events.
          </p>
        </div>
        {org?._id && (
          <button
            type="button"
            onClick={handleConnectGitHub}
            disabled={connecting}
            className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            {connecting ? "Redirecting…" : "Connect GitHub"}
          </button>
        )}
      </div>

      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}

      {showConnectedBanner && (
        <div className="bg-green-500/10 border-green-500/30 flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <p className="font-medium text-green-800 dark:text-green-300">
            GitHub connected successfully.
          </p>
          <p className="text-muted-foreground">
            Next: go to <Link href={`/dashboard/${orgSlug}/projects`} className="text-primary hover:underline font-medium">Projects</Link> and click &quot;New project&quot;. Pick this integration and set <strong>External ID</strong> to your repo (e.g. <code className="bg-muted rounded px-1">owner/repo</code>). That links the repo so Analytics can show data.
          </p>
        </div>
      )}

      {integrations === undefined ? (
        <div className="text-muted-foreground text-sm">Loading integrations…</div>
      ) : integrations.length === 0 ? (
        <div className="border-border bg-muted/20 rounded-lg border p-6 text-center">
          <p className="text-muted-foreground">
            No integrations connected. Click &quot;Connect GitHub&quot; to add one.
          </p>
        </div>
      ) : (
        <div className="border-border overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-border bg-muted/50">
                <th className="text-left p-3 font-medium">Provider</th>
                <th className="text-left p-3 font-medium">Account / org</th>
                <th className="text-left p-3 font-medium">Status</th>
                <th className="w-28 p-3" />
              </tr>
            </thead>
            <tbody>
              {integrations.map((i) => (
                <tr key={i._id} className="border-border border-t">
                  <td className="p-3 capitalize">{i.provider}</td>
                  <td className="text-muted-foreground p-3">
                    {i.providerOrgName ?? "—"}
                  </td>
                  <td className="p-3">
                    <span
                      className={
                        i.status === "active"
                          ? "text-green-600 dark:text-green-400"
                          : "text-muted-foreground"
                      }
                    >
                      {i.status}
                    </span>
                  </td>
                  <td className="p-3">
                    {i.status === "active" && (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(i._id)}
                        className="text-destructive hover:underline text-xs"
                      >
                        Disconnect
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
