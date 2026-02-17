import { DashboardRedirectClient } from "./DashboardRedirectClient";

/**
 * /dashboard with no org: client component fetches listMyOrgs and redirects
 * to first org, or shows "No organization" if empty.
 */
export default function DashboardRootPage() {
  return <DashboardRedirectClient />;
}
