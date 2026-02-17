"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SummaryCard } from "./SummaryCard";

interface OverviewSectionProps {
  orgSlug: string;
  startDate: string;
  endDate: string;
  projectIds: Id<"projects">[];
}

function formatCycleTime(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3600_000) return `${(ms / 60_000).toFixed(1)} min`;
  const hours = ms / 3600_000;
  if (hours < 24) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

function formatPercent(rate: number | null): string {
  if (rate == null) return "—";
  return `${(rate * 100).toFixed(0)}%`;
}

export function OverviewSection({
  orgSlug,
  startDate,
  endDate,
  projectIds,
}: OverviewSectionProps) {
  const data = useQuery(api.dashboard.getOrgMetricsSummary, {
    orgSlug,
    startDate,
    endDate,
    projectIds: projectIds.length > 0 ? projectIds : undefined,
  });

  if (data === undefined) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-muted/50 h-24 animate-pulse rounded-lg"
          />
        ))}
      </div>
    );
  }

  if (data === null) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No data for this range. Connect repositories and ensure events are
        being ingested.
      </p>
    );
  }

  const s = data.summary;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Overview</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          title="Avg PR cycle time"
          value={formatCycleTime(s.avgPrCycleTimeMs)}
          subtext="Open → merge"
        />
        <SummaryCard
          title="Merge rate"
          value={formatPercent(s.mergeRate)}
          subtext="Merged / closed"
        />
        <SummaryCard
          title="Deployments"
          value={s.deployments}
          subtext="In range"
        />
        <SummaryCard
          title="Commits"
          value={s.commits}
          subtext="In range"
        />
        <SummaryCard title="PRs merged" value={s.prsMerged} />
        <SummaryCard title="PRs opened" value={s.prsOpened} />
        <SummaryCard title="Reviews" value={s.reviewsSubmitted} />
      </div>
    </div>
  );
}
