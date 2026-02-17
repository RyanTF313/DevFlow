/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analytics from "../analytics.js";
import type * as auditLogs from "../auditLogs.js";
import type * as clerkSync from "../clerkSync.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as githubWebhookProcessing from "../githubWebhookProcessing.js";
import type * as githubWebhooks from "../githubWebhooks.js";
import type * as http from "../http.js";
import type * as integrations from "../integrations.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_logger from "../lib/logger.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as organizations from "../organizations.js";
import type * as projects from "../projects.js";
import type * as syncFromClerk from "../syncFromClerk.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  analytics: typeof analytics;
  auditLogs: typeof auditLogs;
  clerkSync: typeof clerkSync;
  crons: typeof crons;
  dashboard: typeof dashboard;
  githubWebhookProcessing: typeof githubWebhookProcessing;
  githubWebhooks: typeof githubWebhooks;
  http: typeof http;
  integrations: typeof integrations;
  "lib/auth": typeof lib_auth;
  "lib/errors": typeof lib_errors;
  "lib/logger": typeof lib_logger;
  "lib/permissions": typeof lib_permissions;
  organizations: typeof organizations;
  projects: typeof projects;
  syncFromClerk: typeof syncFromClerk;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
