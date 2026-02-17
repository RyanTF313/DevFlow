"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrgSlug } from "@/hooks/use-org-slug";

const MAX_DAYS = 90;

function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString();
}

function formatAction(action: string): string {
  return action.replace(/\./g, " · ");
}

export default function AuditPage() {
  const orgSlug = useOrgSlug();
  const [sinceMs, setSinceMs] = useState<number | undefined>(() => {
    const now = Date.now();
    return now - 7 * 24 * 60 * 60 * 1000; // last 7 days default
  });

  const entries = useQuery(
    api.auditLogs.listByOrg,
    orgSlug ? { orgSlug, sinceMs, limit: 50 } : "skip"
  );

  const setDays = (days: number) => {
    const now = Date.now();
    setSinceMs(now - days * 24 * 60 * 60 * 1000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Audit log</h1>
          <p className="text-muted-foreground text-sm">
            Who did what and when. Manager role or above. Max {MAX_DAYS} days.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className="border-input hover:bg-muted rounded-md border px-3 py-1.5 text-sm"
            >
              Last {d} days
            </button>
          ))}
        </div>
      </div>

      {entries === undefined ? (
        <div className="text-muted-foreground text-sm">Loading audit log…</div>
      ) : entries.length === 0 ? (
        <div className="border-border bg-muted/20 rounded-lg border p-6 text-center">
          <p className="text-muted-foreground">No audit entries in this range.</p>
        </div>
      ) : (
        <div className="border-border overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-border bg-muted/50">
                <th className="text-left p-3 font-medium">Time</th>
                <th className="text-left p-3 font-medium">Action</th>
                <th className="text-left p-3 font-medium">Resource</th>
                <th className="text-left p-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e._id} className="border-border border-t">
                  <td className="text-muted-foreground whitespace-nowrap p-3 text-xs">
                    {formatTime(e.createdAt)}
                  </td>
                  <td className="p-3 font-medium">
                    {formatAction(e.action)}
                  </td>
                  <td className="text-muted-foreground p-3">{e.resourceType}</td>
                  <td className="text-muted-foreground max-w-xs truncate p-3 text-xs">
                    {e.metadata
                      ? JSON.stringify(e.metadata)
                      : e.resourceId ?? "—"}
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
