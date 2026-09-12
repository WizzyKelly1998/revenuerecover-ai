import pino from "pino";

const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info");

/**
 * Structured JSON logger. Redaction covers every path where a secret or message body could
 * accidentally be attached; add to the list rather than removing from it.
 */
export const logger = pino({
  level,
  redact: {
    paths: [
      "password",
      "*.password",
      "passwordHash",
      "*.passwordHash",
      "token",
      "*.token",
      "secret",
      "*.secret",
      "apiKey",
      "*.apiKey",
      "authorization",
      "*.authorization",
      "cookie",
      "*.cookie",
      "headers.authorization",
      "headers.cookie",
      "body",
      "*.body",
      "Body",
      "*.Body",
      "recoveryCodes",
      "*.recoveryCodes",
    ],
    censor: "[redacted]",
  },
  base: { service: "revenuerecover" },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export type Logger = typeof logger;
