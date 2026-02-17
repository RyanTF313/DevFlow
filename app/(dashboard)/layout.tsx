import { ReactNode } from "react";
import DashboardAuthGuard from "@/components/dashboard/DashboardAuthGuard";

export default function DashboardGroupLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <DashboardAuthGuard>{children}</DashboardAuthGuard>;
}
