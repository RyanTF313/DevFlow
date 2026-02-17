/**
 * Structured errors for Convex functions.
 * Use stable codes so clients and monitoring can branch without parsing messages.
 * Messages are generic (no role or internal detail) for production.
 */

export const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
} as const;

export type ErrorCodeType = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppError extends Error {
  readonly code: ErrorCodeType;

  constructor(code: ErrorCodeType, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function UnauthorizedError(message = "Authentication required.") {
  return new AppError(ErrorCode.UNAUTHORIZED, message);
}

export function ForbiddenError(message = "You do not have permission to perform this action.") {
  return new AppError(ErrorCode.FORBIDDEN, message);
}

export function NotFoundError(message = "Resource not found.") {
  return new AppError(ErrorCode.NOT_FOUND, message);
}

export function ConflictError(message: string) {
  return new AppError(ErrorCode.CONFLICT, message);
}

/** Type guard for client-side handling. */
export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError && typeof (e as AppError).code === "string";
}
