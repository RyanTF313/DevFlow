"use client";

import { ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { UserButton } from "@clerk/nextjs";
import { api } from "@/convex/_generated/api";
import AppSidebar from "./AppSidebar";
import OrgSwitcher from "./OrgSwitcher";

interface DashboardShellProps {
  orgSlug: string;
  children: ReactNode;
}

export default function DashboardShell({ orgSlug, children }: DashboardShellProps) {
  const org = useQuery(api.organizations.getBySlug, { slug: orgSlug });

  if (org === undefined) {
    return (
      <div className="flex min-h-screen">
        <div className="border-r border-border w-56 bg-muted/30" />
        <div className="flex flex-1 flex-col">
          <header className="border-b border-border h-14 px-4 flex items-center justify-end gap-4" />
          <main className="flex-1 p-6">
            <div className="bg-muted/50 animate-pulse rounded-lg h-64" />
          </main>
        </div>
      </div>
    );
  }

  if (org === null) {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="text-center space-y-4">
          <h1 className="text-xl font-semibold">Organization not found</h1>
          <p className="text-muted-foreground text-sm">
            This organization doesn’t exist or you don’t have access to it.
          </p>
          <Link
            href="/dashboard"
            className="text-primary hover:underline text-sm font-medium"
          >
            Go to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <AppSidebar />
      <div className="flex flex-1 flex-col min-w-0">
        <header className="border-b border-border flex h-14 shrink-0 items-center justify-between gap-4 px-4">
          <OrgSwitcher />
          <UserButton afterSignOutUrl="/" />
        </header>
        <main className="flex-1 overflow-auto p-6">{children}</main>
      </div>
    </div>
  );
}
