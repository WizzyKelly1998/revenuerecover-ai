import { defineConfig } from "drizzle-kit";

// drizzle-kit only needs the schema to generate SQL; DATABASE_URL is used for `studio`/`push`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://localhost:5432/revenuerecover" },
  strict: true,
  verbose: true,
});
