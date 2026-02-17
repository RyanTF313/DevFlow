"use client";

import { useOrgSlug } from "@/hooks/use-org-slug";
import { useAnalyticsFilters } from "@/hooks/use-analytics-filters";
import { OverviewSection } from "./OverviewSection";

/**
 * Renders analytics sections (Overview, By project, By developer, Deployments).
 * Reads filters from URL via useAnalyticsFilters; each section fetches its own data.
 */
export function AnalyticsContent() {
  const orgSlug = useOrgSlug();
  const { startDate, endDate, projectIds } = useAnalyticsFilters();

  if (!orgSlug) return null;

  return (
    <div className="space-y-8">
      <OverviewSection
        orgSlug={orgSlug}
        startDate={startDate}
        endDate={endDate}
        projectIds={projectIds}
      />
      {/* Placeholder for future sections: ByProjectSection, ByDeveloperSection, DeploymentsSection */}
    </div>
  );
}
