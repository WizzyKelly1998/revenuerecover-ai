import "./_load-env";
import { closeDb, runMigrations } from "@/db/client";
import { createAdminUser } from "@/services/admin.service";

/**
 * Create a platform administrator.
 *   npm run admin:create -- admin@example.com "Strong Password 123" "Jane Doe" SUPER_ADMIN
 * MFA enrolment happens on first sign-in at /ops/login.
 */
async function main() {
  const [email, password, name = "Administrator", role = "SUPER_ADMIN"] = process.argv.slice(2);
  if (!email || !password) {
    console.error("usage: npm run admin:create -- <email> <password> [name] [SUPER_ADMIN|SUPPORT|READ_ONLY]");
    process.exit(1);
  }
  await runMigrations();
  const row = await createAdminUser({ email, password, name, role: role as "SUPER_ADMIN" | "SUPPORT" | "READ_ONLY" });
  console.log(`Admin created: ${row.email} (${row.id}). Sign in at /ops/login and complete MFA setup.`);
  await closeDb();
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
