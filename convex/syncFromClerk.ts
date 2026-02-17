"use node";

/**
 * Sync the current user and their organizations/memberships from Clerk into Convex.
 * Use when orgs exist in Clerk but not in Convex (e.g. webhook wasn't set up yet).
 * Requires CLERK_SECRET_KEY in Convex (Clerk Dashboard → API Keys → Secret key).
 */

import { action } from "./_generated/server";
import { internal } from "./_generated/api";

const CLERK_API_BASE = "https://api.clerk.com/v1";

async function clerkGet<T>(secret: string, path: string): Promise<T> {
  const res = await fetch(`${CLERK_API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Clerk API ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

export const syncMyOrganizationsFromClerk = action({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity?.subject) {
      throw new Error("Not signed in");
    }
    const clerkUserId = identity.subject;

    const secret = process.env.CLERK_SECRET_KEY;
    if (!secret || !secret.startsWith("sk_")) {
      throw new Error("CLERK_SECRET_KEY not set in Convex. Add it in Dashboard → Settings → Environment Variables (Clerk Dashboard → API Keys → Secret key).");
    }

    const userJson = await clerkGet<{
      id: string;
      email_addresses?: { email_address: string }[];
      first_name?: string;
      last_name?: string;
      image_url?: string;
    }>(secret, `/users/${clerkUserId}`);

    const primaryEmail =
      userJson.email_addresses?.[0]?.email_address ?? "";
    const name = [userJson.first_name, userJson.last_name].filter(Boolean).join(" ") || undefined;

    await ctx.runMutation(internal.clerkSync.syncUser, {
      clerkUserId: userJson.id,
      email: primaryEmail || `${userJson.id}@clerk.sync`,
      name,
      imageUrl: userJson.image_url,
    });

    const membershipsRes = await clerkGet<{
      data: {
        id: string;
        role: string;
        organization: { id: string; name?: string; slug?: string; image_url?: string };
        public_user_data?: { user_id: string };
      }[];
    }>(secret, `/users/${clerkUserId}/organization_memberships?limit=100`);

    const memberships = membershipsRes.data ?? [];
    let orgsSynced = 0;

    for (const m of memberships) {
      const org = m.organization;
      if (!org?.id) continue;

      let name = org.name ?? "Organization";
      let slug = org.slug ?? "";
      if (!slug) {
        slug = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "org";
        slug = `${slug}-${org.id.slice(-8)}`;
      }

      await ctx.runMutation(internal.clerkSync.syncOrganization, {
        clerkOrgId: org.id,
        name,
        slug,
        imageUrl: org.image_url,
      });
      orgsSynced += 1;

      await ctx.runMutation(internal.clerkSync.syncMembership, {
        clerkMembershipId: m.id,
        clerkOrgId: org.id,
        clerkUserId: userJson.id,
        role: m.role ?? "member",
      });
    }

    return { ok: true, orgsSynced, membershipsCount: memberships.length };
  },
});
