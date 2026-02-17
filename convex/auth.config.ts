import type { AuthConfig } from "convex/server";

/**
 * Convex auth configuration for Clerk.
 *
 * - Clerk Dashboard: create a JWT template named exactly "convex" (Convex preset).
 * - Set CLERK_JWT_ISSUER_DOMAIN in Convex Dashboard (per deployment) to your
 *   Clerk Frontend API URL (e.g. https://xxx.clerk.accounts.dev or https://clerk.yourdomain.com).
 *
 * The JWT's `sub` claim is the Clerk user ID; use it to look up Convex users
 * via the `by_clerk_user_id` index. Never trust org_id from the client for
 * authorization—always validate membership in Convex.
 */
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
