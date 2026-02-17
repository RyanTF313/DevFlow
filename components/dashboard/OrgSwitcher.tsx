"use client";

import { useRouter, usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrgSlug } from "@/hooks/use-org-slug";

export default function OrgSwitcher() {
  const orgs = useQuery(api.organizations.listMyOrgs);
  const orgSlug = useOrgSlug();
  const router = useRouter();
  const pathname = usePathname();

  if (orgs === undefined) {
    return (
      <div className="h-9 w-40 animate-pulse rounded-md bg-muted" aria-hidden />
    );
  }

  if (orgs.length === 0) {
    return (
      <span className="text-muted-foreground text-sm">
        No organization
      </span>
    );
  }

  const currentOrg = orgs.find((o) => o?.slug === orgSlug) ?? orgs[0];
  const basePath = pathname?.split("/").slice(0, 3).join("/") ?? "/dashboard";

  const handleSelect = (slug: string) => {
    if (slug === orgSlug) return;
    const newPath = `/dashboard/${slug}`;
    router.push(newPath);
  };

  return (
    <div className="relative">
      <select
        value={currentOrg?.slug ?? ""}
        onChange={(e) => handleSelect(e.target.value)}
        className="bg-background border-input focus:ring-ring h-9 min-w-[10rem] cursor-pointer appearance-none rounded-md border px-3 py-1.5 text-sm focus:outline-none focus:ring-2"
        aria-label="Switch organization"
      >
        {orgs.map((org) =>
          org ? (
            <option key={org._id} value={org.slug}>
              {org.name}
            </option>
          ) : null
        )}
      </select>
      <span
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      >
        ▼
      </span>
    </div>
  );
}
