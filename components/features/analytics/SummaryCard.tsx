"use client";

import { ReactNode } from "react";

interface SummaryCardProps {
  title: string;
  value: ReactNode;
  subtext?: string;
}

export function SummaryCard({ title, value, subtext }: SummaryCardProps) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm">
      <p className="text-muted-foreground text-sm font-medium">{title}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {subtext != null && subtext !== "" && (
        <p className="text-muted-foreground mt-0.5 text-xs">{subtext}</p>
      )}
    </div>
  );
}
