import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Greps the tree for credential-shaped strings. Exits 1 on a hit. Run in CI. */
const PATTERNS: Array<[string, RegExp]> = [
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["Stripe live secret", /sk_live_[0-9a-zA-Z]{20,}/],
  ["Stripe test secret", /sk_test_[0-9a-zA-Z]{20,}/],
  ["Stripe webhook secret", /whsec_[0-9a-zA-Z]{20,}/],
  ["Twilio auth token / SID", /\b(AC|SK)[0-9a-f]{32}\b/],
  ["Anthropic key", /sk-ant-[0-9a-zA-Z_-]{20,}/],
  ["Google OAuth client secret", /GOCSPX-[0-9A-Za-z_-]{20,}/],
  ["Private key block", /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["Generic secret assignment", /(SECRET|TOKEN|PASSWORD|API_KEY)\s*=\s*["'][^"'\s]{16,}["']/],
];
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".data", "drizzle", "coverage", "playwright-report", "test-results"]);
const SKIP_FILES = new Set([".env.example", "scan-secrets.ts", "package-lock.json"]);

let hits = 0;
function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(p);
      continue;
    }
    if (SKIP_FILES.has(name) || name.startsWith(".env")) continue;
    if (!/\.(ts|tsx|js|mjs|json|md|yml|yaml|env|txt)$/.test(name)) continue;
    const text = readFileSync(p, "utf8");
    for (const [label, re] of PATTERNS) {
      const m = text.match(re);
      if (!m || /placeholder|example|your-|xxxx|CHANGE_ME/i.test(m[0])) continue;
      // The generic pattern also matches obviously fake fixture values in tests; provider-shaped
      // patterns above are never relaxed.
      if (label.startsWith("Generic") && /(test|e2e|dummy|fixture)|-test-|test-/i.test(m[0])) continue;
      {
        hits++;
        console.error(`${label}: ${p}`);
      }
    }
  }
}
walk(process.cwd());
if (hits) {
  console.error(`\n${hits} potential secret(s) found. Remove them and rotate the credentials.`);
  process.exit(1);
}
console.log("No credential-shaped strings found.");
