/**
 * Application error hierarchy. Route handlers map these to safe HTTP responses; anything else
 * becomes a generic 500 with a request id, never a stack trace.
 */
export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "PLAN_LIMIT"
  | "PROVIDER_ERROR"
  | "SETUP_REQUIRED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  PLAN_LIMIT: 402,
  PROVIDER_ERROR: 502,
  SETUP_REQUIRED: 409,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export const badRequest = (m = "Bad request", d?: unknown) => new AppError("BAD_REQUEST", m, d);
export const validationError = (m = "Validation failed", d?: unknown) => new AppError("VALIDATION_ERROR", m, d);
export const unauthorized = (m = "Authentication required") => new AppError("UNAUTHORIZED", m);
export const forbidden = (m = "You do not have permission to do that") => new AppError("FORBIDDEN", m);
export const notFound = (m = "Not found") => new AppError("NOT_FOUND", m);
export const conflict = (m = "Conflict", d?: unknown) => new AppError("CONFLICT", m, d);
export const rateLimited = (m = "Too many requests. Please slow down.") => new AppError("RATE_LIMITED", m);
export const planLimit = (m = "This action exceeds your plan limits.") => new AppError("PLAN_LIMIT", m);
export const providerError = (m = "A third-party service failed.") => new AppError("PROVIDER_ERROR", m);
export const setupRequired = (m = "This integration is not configured yet.") => new AppError("SETUP_REQUIRED", m);

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}
