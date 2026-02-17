"use client";

import { Suspense } from "react";
import {
  AnalyticsFilters,
  AnalyticsContent,
  AnalyticsErrorBoundary,
} from "@/components/features/analytics";

function AnalyticsFiltersFallback() {
  return (
    <div className="flex flex-wrap items-end gap-4 border-b border-border pb-4">
      <div className="bg-muted/50 h-10 w-28 animate-pulse rounded-md" />
      <div className="bg-muted/50 h-10 w-28 animate-pulse rounded-md" />
      <div className="bg-muted/50 h-10 w-32 animate-pulse rounded-md" />
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <p className="text-muted-foreground text-sm">
          DORA metrics, velocity, and delivery health. Use filters to change the
          date range or scope by project.
        </p>
      </div>
      <Suspense fallback={<AnalyticsFiltersFallback />}>
        <AnalyticsFilters />
      </Suspense>
      <AnalyticsErrorBoundary>
        <AnalyticsContent />
      </AnalyticsErrorBoundary>
    </div>
  );
}
