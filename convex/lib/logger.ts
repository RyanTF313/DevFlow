/**
 * Structured logging for Convex functions.
 * Emits one JSON line per log; stay under Convex 4 KiB line limit.
 * Use for webhook, aggregation, and retention events so streamers can parse and alert.
 */

const LOG_PREFIX = "[DevFlow]";
const MAX_LINE_BYTES = 3800; // leave headroom under 4 KiB

export type LogLevel = "info" | "warn" | "error";

export interface LogPayload {
  event: string;
  message?: string;
  [key: string]: string | number | boolean | undefined;
}

function truncate(str: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(str).length <= maxBytes) return str;
  let n = str.length;
  while (n > 0 && encoder.encode(str.slice(0, n)).length > maxBytes) n -= 1;
  return str.slice(0, n) + "...";
}

function serialize(payload: LogPayload, level: LogLevel): string {
  const { event, message, ...rest } = payload;
  const obj = {
    ts: Date.now(),
    event,
    level,
    message,
    ...rest,
  };
  const line = JSON.stringify(obj);
  if (new TextEncoder().encode(line).length <= MAX_LINE_BYTES) return line;
  return truncate(line, MAX_LINE_BYTES);
}

/**
 * Log at info level (e.g. webhook accepted, aggregation run summary).
 */
export function logInfo(payload: LogPayload): void {
  console.log(LOG_PREFIX, serialize(payload, "info"));
}

/**
 * Log at warn level (e.g. webhook rejected, aggregation capped).
 */
export function logWarn(payload: LogPayload): void {
  console.warn(LOG_PREFIX, serialize(payload, "warn"));
}

/**
 * Log at error level (e.g. webhook process failed). Use for alerting.
 */
export function logError(payload: LogPayload): void {
  console.error(LOG_PREFIX, serialize(payload, "error"));
}
