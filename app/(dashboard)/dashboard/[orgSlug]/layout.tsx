import { ReactNode } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";

interface OrgLayoutProps {
  children: ReactNode;
  params: Promise<{ orgSlug: string }>;
}

export default async function OrgLayout({ children, params }: OrgLayoutProps) {
  const { orgSlug } = await params;
  return <DashboardShell orgSlug={orgSlug}>{children}</DashboardShell>;
}
