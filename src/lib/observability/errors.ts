import { logger } from "./logger";

type Context = Record<string, unknown>;

/**
 * Central error sink. When SENTRY_DSN is configured, wire `@sentry/nextjs` here; until then we log.
 * Never pass secrets or message bodies in `context`.
 */
export function captureException(err: unknown, context: Context = {}): void {
  const error = err instanceof Error ? err : new Error(String(err));
  logger.error({ err: { name: error.name, message: error.message, stack: error.stack }, ...context }, "exception");
}

export function captureMessage(message: string, context: Context = {}): void {
  logger.warn(context, message);
}
