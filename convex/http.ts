import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { logInfo, logWarn } from "./lib/logger";

const http = httpRouter();

/** Max webhook body size (1 MiB). Reject larger payloads to avoid OOM and abuse. */
const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;

/**
 * GitHub webhook endpoint. Validates payload shape and idempotency, enqueues processing.
 * Return 200 quickly so GitHub does not retry; processing runs in a Convex action.
 */
http.route({
  path: "/webhooks/github",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    const deliveryId = request.headers.get("x-github-delivery");
    const signature = request.headers.get("x-hub-signature-256");
    const eventType = request.headers.get("x-github-event") ?? "unknown";

    const contentLength = request.headers.get("content-length");
    if (contentLength !== null && contentLength !== "") {
      const len = parseInt(contentLength, 10);
      if (!Number.isFinite(len) || len > MAX_WEBHOOK_BODY_BYTES) {
        return new Response("Payload too large", { status: 413 });
      }
    }

    let rawBody: string;
    try {
      rawBody = await request.text();
    } catch {
      return new Response("Bad request: body read failed", { status: 400 });
    }

    if (rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
      logWarn({
        event: "webhook.delivery.rejected",
        message: "Payload too large",
        reason: "body exceeds max size",
      });
      return new Response("Payload too large", { status: 413 });
    }

    if (!deliveryId || !signature) {
      logWarn({
        event: "webhook.delivery.rejected",
        message: "Missing webhook headers",
        reason: "missing x-github-delivery or x-hub-signature-256",
      });
      return new Response("Missing x-github-delivery or x-hub-signature-256", { status: 400 });
    }

    let installationId: string;
    try {
      const payload = JSON.parse(rawBody) as { installation?: { id?: unknown } };
      const inst = payload?.installation;
      if (inst && typeof inst === "object" && typeof inst.id === "number") {
        installationId = String(inst.id);
      } else {
        installationId = String((payload as { installation_id?: unknown }).installation_id ?? "");
      }
      if (!installationId || installationId === "undefined") {
        return new Response("Missing installation id in payload", { status: 400 });
      }
    } catch {
      return new Response("Invalid JSON or missing installation", { status: 400 });
    }

    const result = await ctx.runMutation(internal.githubWebhooks.insertDelivery, {
      deliveryId,
      installationId,
      eventType,
      rawBody,
      signature,
    });

    if (result.accepted) {
      logInfo({
        event: "webhook.delivery.accepted",
        message: "Webhook delivery accepted",
        deliveryId,
        eventType,
        installationId,
      });
    }

    // Processing is scheduled inside the mutation (runAfter 0) so we return 200 immediately.
    return new Response(null, { status: 200 });
  }),
});

/**
 * GitHub App installation callback. GitHub redirects here with ?installation_id=...&state=...
 * Verifies state via pending row, completes install via internal mutation, redirects to app.
 */
http.route({
  path: "/github/callback",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const stateId = url.searchParams.get("state");
    const installationId = url.searchParams.get("installation_id");
    const setupAction = url.searchParams.get("setup_action"); // optional: "install" | "update"

    if (!stateId || !installationId) {
      return new Response(
        "Missing state or installation_id. Please try connecting again from the dashboard.",
        { status: 400, headers: { "Content-Type": "text/plain" } }
      );
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const redirectBase = appUrl.replace(/\/$/, "");

    try {
      const result = await ctx.runMutation(internal.integrations.completeGitHubInstall, {
        stateId,
        installationId,
        providerOrgName: url.searchParams.get("org_name") ?? undefined,
        providerOrgAvatarUrl: undefined,
      });

      if (result.orgSlug) {
        return Response.redirect(
          `${redirectBase}/dashboard/${result.orgSlug}/integrations?connected=1`,
          302
        );
      }
      return Response.redirect(`${redirectBase}/dashboard?github_connected=1`, 302);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Connection failed.";
      return Response.redirect(
        `${redirectBase}/dashboard?github_error=${encodeURIComponent(message)}`,
        302
      );
    }
  }),
});

/** Base64 decode to Uint8Array (no Node Buffer). */
function base64DecodeToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Base64 encode from ArrayBuffer. */
function base64Encode(buffer: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

/** Constant-time compare two base64 strings. */
function timingSafeEqualB64(a: string, b: string): boolean {
  const bufA = base64DecodeToBytes(a);
  const bufB = base64DecodeToBytes(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i];
  return diff === 0;
}

/**
 * Verify Clerk (Svix) webhook signature using Web Crypto (no Node).
 * Secret from Clerk Dashboard → Webhooks → Signing secret (whsec_...).
 */
async function verifyClerkWebhook(rawBody: string, headers: Headers, secret: string): Promise<boolean> {
  const svixId = headers.get("svix-id");
  const svixTimestamp = headers.get("svix-timestamp");
  const svixSignature = headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature || !secret.startsWith("whsec_")) return false;
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const secretBytes = base64DecodeToBytes(secret.slice(6));
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedContent)
  );
  const expected = base64Encode(sigBuffer);
  const parts = svixSignature.split(",").map((p) => p.trim());
  for (const part of parts) {
    if (part.startsWith("v1,")) {
      const sig = part.slice(3);
      if (timingSafeEqualB64(sig, expected)) return true;
    }
  }
  return false;
}

/**
 * Clerk webhook: sync organization, user, and membership events to Convex.
 * In Clerk Dashboard add endpoint https://<deployment>.convex.site/webhooks/clerk
 * and subscribe to organization.*, user.*, organizationMembership.*.
 * Set CLERK_WEBHOOK_SECRET in Convex to the endpoint's signing secret.
 */
http.route({
  path: "/webhooks/clerk",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    const secret = process.env.CLERK_WEBHOOK_SECRET;
    if (!secret) {
      logWarn({ event: "clerk.webhook.skipped", message: "CLERK_WEBHOOK_SECRET not set" });
      return new Response("Webhook not configured", { status: 501 });
    }
    let rawBody: string;
    try {
      rawBody = await request.text();
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
      return new Response("Payload too large", { status: 413 });
    }
    if (!(await verifyClerkWebhook(rawBody, request.headers, secret))) {
      logWarn({ event: "clerk.webhook.rejected", message: "Invalid signature" });
      return new Response("Invalid signature", { status: 401 });
    }
    let payload: { type?: string; data?: Record<string, unknown> };
    try {
      payload = JSON.parse(rawBody) as { type?: string; data?: Record<string, unknown> };
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const eventType = payload.type ?? "";
    const data = payload.data ?? {};

    try {
      if (eventType === "user.created" || eventType === "user.updated") {
        const id = data.id as string | undefined;
        const emails = (data.email_addresses as { email_address: string }[] | undefined) ?? [];
        const primary = emails[0]?.email_address ?? "";
        const firstName = (data.first_name as string) ?? "";
        const lastName = (data.last_name as string) ?? "";
        const name = [firstName, lastName].filter(Boolean).join(" ") || undefined;
        if (id && primary) {
          await ctx.runMutation(internal.clerkSync.syncUser, {
            clerkUserId: id,
            email: primary,
            name,
            imageUrl: data.image_url as string | undefined,
          });
        }
      } else if (eventType === "organization.created" || eventType === "organization.updated") {
        const id = data.id as string | undefined;
        const name = (data.name as string) ?? "";
        let slug = (data.slug as string)?.trim() ?? "";
        if (!slug) {
          const base =
            name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") || "org";
          slug = id ? `${base}-${id.slice(-8)}` : base;
        }
        if (id && name) {
          await ctx.runMutation(internal.clerkSync.syncOrganization, {
            clerkOrgId: id,
            name,
            slug,
            imageUrl: data.image_url as string | undefined,
          });
        }
      } else if (eventType === "organization.deleted") {
        const id = data.id as string | undefined;
        if (id) await ctx.runMutation(internal.clerkSync.deleteOrganization, { clerkOrgId: id });
      } else if (
        eventType === "organizationMembership.created" ||
        eventType === "organizationMembership.updated"
      ) {
        const membershipId = data.id as string | undefined;
        const orgObj = data.organization as string | { id?: string } | undefined;
        const orgId = typeof orgObj === "string" ? orgObj : orgObj?.id;
        const pub = data.public_user_data as { user_id?: string } | undefined;
        const userId = pub?.user_id ?? (data.user_id as string | undefined);
        const role = (data.role as string) ?? "member";
        if (membershipId && orgId && userId) {
          await ctx.runMutation(internal.clerkSync.syncMembership, {
            clerkMembershipId: membershipId,
            clerkOrgId: orgId,
            clerkUserId: userId,
            role,
          });
        }
      } else if (eventType === "organizationMembership.deleted") {
        const orgObj = data.organization as string | { id?: string } | undefined;
        const orgId = typeof orgObj === "string" ? orgObj : orgObj?.id;
        const pub = data.public_user_data as { user_id?: string } | undefined;
        const userId = pub?.user_id ?? (data.user_id as string | undefined);
        if (orgId && userId) {
          await ctx.runMutation(internal.clerkSync.removeMembership, {
            clerkOrgId: orgId,
            clerkUserId: userId,
          });
        }
      }
    } catch (err) {
      logWarn({
        event: "clerk.webhook.error",
        message: "Sync failed",
        type: eventType,
        error: err instanceof Error ? err.message : String(err),
      });
      return new Response("Sync failed", { status: 500 });
    }
    return new Response(null, { status: 200 });
  }),
});

export default http;
