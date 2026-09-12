import "./_load-env";
import { eq } from "drizzle-orm";
import { closeDb, getDb, runMigrations, schema } from "@/db/client";
import { hashPassword } from "@/lib/auth/password";
import { createDemoWorkspace } from "@/lib/demo/seed";
import { createAdminUser } from "@/services/admin.service";

/**
 * Local development seed: a verified user (owner@example.com / DevPassword123) with a demo
 * workspace, plus a platform admin (admin@example.com / AdminPassword123 — MFA enrolled on
 * first sign-in at /ops/login). Never run against production.
 *
 * With PGlite (the default local database) stop the dev server before running this script:
 * PGlite is single-process.
 */
async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed in production");
  await runMigrations();
  const db = await getDb();
  const email = "owner@example.com";
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (!user) {
    [user] = await db.insert(schema.users).values({ email, passwordHash: await hashPassword("DevPassword123"), firstName: "Dana", lastName: "Owner", emailVerifiedAt: new Date() }).returning();
    console.log(`Created ${email} / DevPassword123`);
  }
  const demo = await createDemoWorkspace(user.id, { ip: null, userAgent: "seed" });
  console.log(`Demo workspace ${demo.created ? "created" : "already exists"}: ${demo.organizationId}`);
  const admin = await db.query.adminUsers.findFirst({ where: eq(schema.adminUsers.email, "admin@example.com") });
  if (!admin) {
    await createAdminUser({ email: "admin@example.com", password: "AdminPassword123", name: "Platform Admin", role: "SUPER_ADMIN" });
    console.log("Created admin@example.com / AdminPassword123 (sign in at /ops/login)");
  }
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
