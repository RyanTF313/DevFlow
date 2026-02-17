"use client";

import { useParams } from "next/navigation";

/**
 * Returns the current org slug from the route params.
 * Use only inside routes under [orgSlug] (e.g. /dashboard/[orgSlug]/...).
 */
export function useOrgSlug(): string | null {
  const params = useParams();
  const slug = params?.orgSlug;
  return typeof slug === "string" ? slug : null;
}
