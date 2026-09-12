import "./_load-env";
import { closeDb, runMigrations } from "@/db/client";

async function main() {
  await runMigrations();
  console.log("Migrations applied.");
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
