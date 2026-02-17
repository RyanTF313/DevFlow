"use client";

import Link from "next/link";
import { useOrgSlug } from "@/hooks/use-org-slug";

export default function SettingsPage() {
  const orgSlug = useOrgSlug();
  const orgProfileHref = orgSlug ? `/dashboard/${orgSlug}/organization-profile` : "#";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <p className="text-muted-foreground">
        Organization settings. Visible only to admins when RBAC is enforced in
        the UI.
      </p>
      {orgSlug && (
        <div className="space-y-2 text-sm">
          <p>
            <Link
              href={orgProfileHref}
              className="text-primary hover:underline font-medium"
            >
              Manage organization
            </Link>
            {" "}
            (edit name, slug, members, or delete) in the organization profile.
          </p>
          <p>
            <Link
              href="/dashboard/setup"
              className="text-primary hover:underline font-medium"
            >
              Integration setup
            </Link>
            {" "}
            — get Convex, Clerk, and GitHub URLs and env vars in one place.
          </p>
        </div>
      )}
    </div>
  );
}
