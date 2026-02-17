"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSlug } from "@/hooks/use-org-slug";

export default function IntegrationsPage() {
  const orgSlug = useOrgSlug();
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
