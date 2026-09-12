// Starts the dev server on port 3100 with a fresh PGlite database dedicated to E2E runs.
const { spawn } = require("node:child_process");
const { rmSync } = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const dataDir = path.join(root, ".data", "pglite-e2e");
rmSync(dataDir, { recursive: true, force: true });
const env = {
  ...process.env,
  NODE_ENV: "development",
  PORT: "3100",
  APP_URL: "http://localhost:3100",
  DATABASE_URL: `pglite://${dataDir.replace(/\\/g, "/")}`,
  SESSION_SECRET: "e2e-session-secret-0123456789abcdef0123456789",
  APP_ENCRYPTION_KEY: "e2e-encryption-key-0123456789abcdef0123456789",
  EMAIL_PROVIDER: "console",
  MESSAGING_PROVIDER: "simulated",
  AI_PROVIDER: "simulated",
  DEMO_ENABLED: "true",
  LOG_LEVEL: "info",
  E2E_MAILBOX: path.join(dataDir, "mailbox.jsonl"),
};
const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [next, "dev", "-p", "3100"], { stdio: "inherit", cwd: root, env });
child.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGTERM", () => child.kill("SIGTERM"));
process.on("SIGINT", () => child.kill("SIGINT"));
