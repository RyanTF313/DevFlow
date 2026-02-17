"use client";

import { useRouter, usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrgSlug } from "@/hooks/use-org-slug";
import { useAnalyticsFilters } from "@/hooks/use-analytics-filters";

export function AnalyticsFilters() {
  const orgSlug = useOrgSlug();
  const pathname = usePathname();
  const router = useRouter();
  const { startDate, endDate, projectIds, setFilters } = useAnalyticsFilters();

  const projects = useQuery(
    api.projects.listByOrg,
    orgSlug ? { orgSlug, limit: 100 } : "skip"
  );

  const handleDateChange = (field: "from" | "to", value: string) => {
    let nextStart = startDate;
    let nextEnd = endDate;
    if (field === "from") {
      nextStart = value;
      if (value > endDate) nextEnd = value;
    } else {
      nextEnd = value;
      if (value < startDate) nextStart = value;
    }
    const qs = setFilters({ startDate: nextStart, endDate: nextEnd });
    router.replace(`${pathname}?${qs}`, { scroll: false });
  };

  const handleProjectsChange = (ids: string[] | null) => {
    const qs = setFilters({
      projectIds: ids?.length ? (ids as import("@/convex/_generated/dataModel").Id<"projects">[]) : undefined,
    });
    router.replace(`${pathname}?${qs}`, { scroll: false });
  };

  if (!orgSlug) return null;

  return (
    <div className="flex flex-wrap items-end gap-4 border-b border-border pb-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="analytics-from" className="text-muted-foreground text-xs font-medium">
          From
        </label>
        <input
          id="analytics-from"
          type="date"
          value={startDate}
          onChange={(e) => handleDateChange("from", e.target.value)}
          className="border-input bg-background rounded-md border px-3 py-2 text-sm"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="analytics-to" className="text-muted-foreground text-xs font-medium">
          To
        </label>
        <input
          id="analytics-to"
          type="date"
          value={endDate}
          onChange={(e) => handleDateChange("to", e.target.value)}
          className="border-input bg-background rounded-md border px-3 py-2 text-sm"
        />
      </div>
      {projects != null && projects.length > 0 && (
        <div className="flex flex-col gap-1">
          <label
            htmlFor="analytics-projects"
            className="text-muted-foreground text-xs font-medium"
          >
            Projects
          </label>
          <select
            id="analytics-projects"
            aria-label="Filter by project"
            value={projectIds.length === 0 ? "__all__" : projectIds[0]}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__all__") handleProjectsChange(null);
              else handleProjectsChange([v]);
            }}
            className="border-input bg-background rounded-md border px-3 py-2 text-sm min-w-[180px]"
          >
            <option value="__all__">All projects</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
