"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrgSlug } from "@/hooks/use-org-slug";

type NavPermissionKey = "canViewAnalytics" | "canViewAudit" | "canViewProjects" | "canViewIntegrations";

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  permission?: NavPermissionKey;
}> = [
  { href: "", label: "Overview" },
  { href: "/projects", label: "Projects", permission: "canViewProjects" },
  { href: "/integrations", label: "Integrations", permission: "canViewIntegrations" },
  { href: "/team", label: "Team" },
  { href: "/analytics", label: "Analytics", permission: "canViewAnalytics" },
  { href: "/audit", label: "Audit", permission: "canViewAudit" },
  { href: "/settings", label: "Settings" },
  { href: "/organization-profile", label: "Organization profile" },
];

export default function AppSidebar() {
  const orgSlug = useOrgSlug();
  const pathname = usePathname();
  const navPermissions = useQuery(
    api.organizations.getOrgNavPermissions,
    orgSlug ? { slug: orgSlug } : "skip"
  );

  if (!orgSlug) return null;

  const base = `/dashboard/${orgSlug}`;
  const visibleItems = navPermissions
    ? NAV_ITEMS.filter(
        (item) => !item.permission || navPermissions[item.permission]
      )
    : NAV_ITEMS;

  return (
    <aside className="border-r border-border flex w-56 flex-col bg-muted/30">
      <nav className="flex flex-1 flex-col gap-0.5 p-3" aria-label="Main">
        {visibleItems.map(({ href, label }) => {
          const path = href ? `${base}${href}` : base;
          const isActive =
            path === base
              ? pathname === base || pathname === `${base}/`
              : pathname?.startsWith(path);
          return (
            <Link
              key={path}
              href={path}
              className={
                isActive
                  ? "bg-muted text-foreground rounded-md px-3 py-2 text-sm font-medium"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground rounded-md px-3 py-2 text-sm"
              }
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
