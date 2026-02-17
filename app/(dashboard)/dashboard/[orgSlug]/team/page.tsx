"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrgSlug } from "@/hooks/use-org-slug";

export default function TeamPage() {
  const orgSlug = useOrgSlug();
  const members = useQuery(
    api.organizations.listMembersByOrg,
    orgSlug ? { orgSlug } : "skip"
  );

  const orgProfileHref = orgSlug ? `/dashboard/${orgSlug}/organization-profile` : "#";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Team</h1>
          <p className="text-muted-foreground text-sm">
            View members. Invite, change roles, or remove members in Organization profile.
          </p>
        </div>
        <Link
          href={orgProfileHref}
          className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex rounded-md px-4 py-2 text-sm font-medium"
        >
          Manage members (invite, roles, remove)
        </Link>
      </div>

      {members === undefined ? (
        <div className="text-muted-foreground text-sm">Loading team…</div>
      ) : members.length === 0 ? (
        <div className="border-border bg-muted/20 rounded-lg border p-6 text-center">
          <p className="text-muted-foreground">
            No members listed yet. Sync from Clerk or invite via{" "}
            <Link href={orgProfileHref} className="text-primary underline">
              Organization profile
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="border-border overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-border bg-muted/50">
                <th className="text-left p-3 font-medium">Name</th>
                <th className="text-left p-3 font-medium">Email</th>
                <th className="text-left p-3 font-medium">Role</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m._id} className="border-border border-t">
                  <td className="p-3">{m.name ?? "—"}</td>
                  <td className="text-muted-foreground p-3">{m.email ?? "—"}</td>
                  <td className="p-3 capitalize">{m.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
