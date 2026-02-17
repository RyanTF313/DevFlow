"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { OrganizationProfile } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Clerk OrganizationProfile: edit org (name, slug, image), manage members, delete org.
 * Optional catch-all [[...organization-profile]] lets Clerk's internal routes work (e.g. /members).
 */
export default function OrganizationProfilePage() {
  const params = useParams();
  const orgSlug = params.orgSlug as string;
  const { setActive } = useClerk();
  const org = useQuery(api.organizations.getBySlug, orgSlug ? { slug: orgSlug } : "skip");

  useEffect(() => {
    if (org?.clerkOrgId && setActive) {
      setActive({ organization: org.clerkOrgId });
    }
  }, [org?.clerkOrgId, setActive]);

  if (org === undefined) {
    return (
      <div className="flex min-h-[40rem] items-center justify-center">
        <div className="text-muted-foreground animate-pulse">Loading…</div>
      </div>
    );
  }

  if (org === null) {
    return (
      <div className="flex min-h-[40rem] items-center justify-center">
        <p className="text-muted-foreground">Organization not found.</p>
      </div>
    );
  }

  const basePath = `/dashboard/${orgSlug}/organization-profile`;
  return (
    <div className="flex justify-center py-6">
      <OrganizationProfile
        routing="path"
        path={basePath}
        afterLeaveOrganizationUrl="/dashboard"
        appearance={{
          elements: {
            rootBox: "w-full max-w-4xl",
          },
        }}
      />
    </div>
  );
}
