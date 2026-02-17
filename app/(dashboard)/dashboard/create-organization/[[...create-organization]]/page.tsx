"use client";

import { CreateOrganization } from "@clerk/nextjs";

/**
 * Clerk CreateOrganization with path routing.
 * Optional catch-all [[...create-organization]] lets Clerk's internal steps update the URL.
 */
export default function CreateOrganizationPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6">
      <div className="w-full max-w-md space-y-4 text-center">
        <h1 className="text-xl font-semibold">Create organization</h1>
        <p className="text-muted-foreground text-sm">
          Set up a new organization to manage projects, team, and analytics.
        </p>
        <CreateOrganization
          path="/dashboard/create-organization"
          routing="path"
          afterCreateOrganizationUrl={(org) => (org?.slug ? `/dashboard/${org.slug}` : "/dashboard")}
          skipInvitationScreen={false}
        />
      </div>
    </div>
  );
}
