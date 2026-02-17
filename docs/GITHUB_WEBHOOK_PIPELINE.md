# GitHub Webhook Ingestion Pipeline

Design for a scalable GitHub webhook ingestion pipeline using Convex: HTTP endpoint, idempotency, event validation, async processing, and retry handling.

---

## 1. Overview

- **Endpoint:** `POST /webhooks/github` (Convex HTTP action).
- **Flow:** Validate request → idempotent insert by `X-GitHub-Delivery` → return 200 → process asynchronously (signature verification, resolve org/integration, write to `repoEvents`). Failed deliveries can be retried by a cron.
- **Goals:** Accept high throughput (return 200 quickly), process each delivery exactly once (idempotency), validate payload and signature, and retry transient failures.

---

## 2. Idempotency

- **Delivery key:** GitHub sends a unique `X-GitHub-Delivery` (GUID) per delivery. We use it as the idempotency key.
- **At ingest:** Before inserting, we look up `githubWebhookDeliveries` by `deliveryId`. If a row exists, we do not insert again and still return 200 (GitHub may retry; we treat duplicate as success).
- **At processing:** The processing action loads the delivery by `deliveryId` and skips if `status !== "pending"` (already processed or already failed). So reprocessing the same delivery is a no-op.
- **At write:** Insert into `repoEvents` is idempotent by `deliveryId`: we check for an existing row with that `deliveryId` before inserting. So even if the action runs twice, we only get one event row per delivery.

---

## 3. Event Validation

- **HTTP handler (fast path):**
  - Method must be POST.
  - Headers: `x-github-delivery` and `x-hub-signature-256` required; `x-github-event` optional (stored as event type).
  - Body: must be valid JSON; must contain `installation.id` or `installation_id` (for routing). If validation fails, return 400 and do not persist.
- **Processing action (before writing to repoEvents):**
  - **Signature:** Re-verify `X-Hub-Signature-256` with HMAC-SHA256 using `GITHUB_WEBHOOK_SECRET`. If invalid, mark delivery as failed and do not write to `repoEvents`.
  - **Payload shape:** Ensure `installation.id` is present; optionally `repository.full_name` for project resolution. Invalid or missing required fields → mark failed.
  - **Integration:** Look up our `integrations` row by `provider=github` and `providerInstallationId=installationId`. If not found or not active, mark failed (do not write event).

---

## 4. Retry Handling

- **GitHub retries:** We always return 200 after accepting the delivery (or after detecting a duplicate). So GitHub will not retry the same delivery. Our idempotency ensures duplicate deliveries are harmless.
- **Our processing failures:** If the action fails (e.g. signature invalid, integration missing, or transient error), we mark the delivery as `status: "failed"` and store `errorMessage` and `attemptedAt`.
- **Retry job:** A Convex cron runs every 5 minutes and calls `retryFailedDeliveries`. That action:
  - Calls internal mutation `resetFailedForRetry`: selects up to 10 failed deliveries whose `attemptedAt` is older than 1 minute, sets their status back to `"pending"`, and returns their `deliveryId`s.
  - For each returned `deliveryId`, runs `processDelivery` again.
- **Backoff:** Only failed deliveries older than `minAgeMs` (default 1 minute) are retried, so we avoid hammering the same failing delivery. For stricter backoff (e.g. exponential), you could add an `attemptCount` field and increase `minAgeMs` per attempt.

---

## 5. Data Model

- **`githubWebhookDeliveries`:** One row per incoming delivery.
  - `deliveryId`, `installationId`, `eventType`, `rawBody`, `signature`, `status` (pending | processed | failed), `errorMessage`, `attemptedAt`, `createdAt`.
  - Indexes: `by_delivery_id` (idempotency), `by_status` (retry job), `by_created` (optional for retention).
- **`repoEvents`:** One row per successfully ingested event (for analytics).
  - `orgId`, `integrationId`, `projectId` (optional), `deliveryId`, `eventType`, `externalEventId`, `repoFullName`, `payload` (truncated if large), `createdAt`.
  - Indexes: `by_delivery_id` (idempotent insert), `by_org_created`, `by_integration_created`, `by_project_created` (for time-bounded queries).

---

## 6. Processing Flow (Action)

1. Load delivery by `deliveryId`; if missing or not `pending`, return.
2. Verify signature with `GITHUB_WEBHOOK_SECRET`; if invalid, mark failed and return.
3. Parse JSON body; validate `installation.id`; if invalid, mark failed and return.
4. Look up integration by `installationId`; if not found or not active, mark failed and return.
5. Optionally resolve `projectId` from `integrationId` + `repository.full_name` (externalId).
6. Insert into `repoEvents` (idempotent by `deliveryId`); then mark delivery `processed`. On any exception, mark delivery `failed` with message and rethrow (so Convex can log).

---

## 7. Security

- **Secret:** Store `GITHUB_WEBHOOK_SECRET` in Convex environment (Dashboard → Environment Variables). Use the same value as in the GitHub App / webhook settings.
- **Signature:** Verification is done in the Node action with `crypto.createHmac("sha256", secret, rawBody)` and timing-safe compare. Do not log or expose the raw body or secret.
- **Replay:** Idempotency by `deliveryId` prevents duplicate processing; an attacker replaying the same payload would get 200 but no second write to `repoEvents`.

---

## 8. Scalability and Limits

- **Return 200 quickly:** The HTTP handler only validates and runs the idempotent insert mutation; processing is scheduled with `ctx.scheduler.runAfter(0, processDelivery, …)`, so the response is not blocked by processing.
- **Payload size:** We store `rawBody` in `githubWebhookDeliveries` and a truncated copy in `repoEvents` (e.g. max 500KB) to stay under Convex document limits. Very large webhooks can be truncated in `repoEvents`; the delivery row keeps the full body for reprocessing if needed.
- **Throughput:** Convex will scale the action runs. For “millions of events daily,” ensure the rest of the stack (e.g. aggregation jobs, retention) is designed; this pipeline focuses on ingest and idempotent write to `repoEvents`.

---

## 9. Configuration

- **Convex env:** `GITHUB_WEBHOOK_SECRET` (required for signature verification).
- **GitHub:** In the GitHub App or repo webhook settings, set the webhook URL to `https://<your-deployment>.convex.site/webhooks/github` and choose the events to send (e.g. push, pull_request, repository). Use the same secret as `GITHUB_WEBHOOK_SECRET`.

---

## 10. Implementation Summary

| Component | Location | Purpose |
|-----------|----------|---------|
| HTTP endpoint | `convex/http.ts` | POST /webhooks/github: validate, insert delivery (idempotent), return 200. |
| Insert + schedule | `convex/githubWebhooks.ts` (insertDelivery) | Insert row, schedule processDelivery(0ms). |
| Process action | `convex/githubWebhookProcessing.ts` (processDelivery) | Verify signature, validate payload, resolve integration/project, insert repoEvent, mark processed/failed. |
| Retry action | `convex/githubWebhookProcessing.ts` (retryFailedDeliveries) | Reset failed → pending, run processDelivery for each. |
| Cron | `convex/crons.ts` | Every 5 min: run retryFailedDeliveries. |
| Internal helpers | `convex/githubWebhooks.ts` | getDelivery, markProcessed, markFailed, insertRepoEvent, resetFailedForRetry, listProjectsByIntegrationAndRepo. |
| Integration lookup | `convex/integrations.ts` (getByGitHubInstallationId) | Internal query for installation_id → integration. |

This gives a production-ready, idempotent, validated, and retryable GitHub webhook ingestion pipeline on Convex.
