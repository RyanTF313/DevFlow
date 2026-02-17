"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { Id } from "@/convex/_generated/dataModel";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

function parseDate(s: string): string | null {
  if (!DATE_REGEX.test(s)) return null;
  const t = new Date(s + "T00:00:00.000Z").getTime();
  return Number.isFinite(t) ? s : null;
}

function getDefaultRange(): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 29);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

/**
 * Parses and validates analytics filter state from URL search params.
 * - from, to: YYYY-MM-DD; default last 30 days; max range 366 days.
 * - projects: comma-separated project IDs; invalid IDs are dropped.
 */
export function useAnalyticsFilters() {
  const searchParams = useSearchParams();

  const { startDate, endDate, projectIds } = useMemo(() => {
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const projectsParam = searchParams.get("projects");

    const start = from ? parseDate(from) : null;
    const end = to ? parseDate(to) : null;
    const defaultRange = getDefaultRange();

    let startDate: string;
    let endDate: string;
    if (start && end && start <= end) {
      const startMs = new Date(start + "T00:00:00.000Z").getTime();
      const endMs = new Date(end + "T00:00:00.000Z").getTime();
      const days = (endMs - startMs) / (86400 * 1000) + 1;
      if (days <= MAX_RANGE_DAYS) {
        startDate = start;
        endDate = end;
      } else {
        startDate = defaultRange.startDate;
        endDate = defaultRange.endDate;
      }
    } else {
      startDate = defaultRange.startDate;
      endDate = defaultRange.endDate;
    }

    const projectIds: Id<"projects">[] = [];
    if (projectsParam && projectsParam.trim()) {
      for (const id of projectsParam.split(",")) {
        const trimmed = id.trim();
        if (trimmed.length > 0) projectIds.push(trimmed as Id<"projects">);
      }
    }

    return { startDate, endDate, projectIds };
  }, [searchParams]);

  const setFilters = useCallback(
    (updates: { startDate?: string; endDate?: string; projectIds?: Id<"projects">[] | null }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (updates.startDate !== undefined) params.set("from", updates.startDate);
      if (updates.endDate !== undefined) params.set("to", updates.endDate);
      if (updates.projectIds === null || updates.projectIds === undefined) {
        params.delete("projects");
      } else if (updates.projectIds.length === 0) {
        params.delete("projects");
      } else {
        params.set("projects", updates.projectIds.join(","));
      }
      return params.toString();
    },
    [searchParams]
  );

  return { startDate, endDate, projectIds, setFilters };
}
