import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "./schema";
import { env } from "@/lib/env";

/**
 * Database access. Production uses node-postgres against PostgreSQL. Development and tests can use
 * PGlite (Postgres-in-WASM) so the whole product runs with zero infrastructure.
 *
 *   DATABASE_URL=postgres://user:pass@host:5432/db   → node-postgres pool
 *   DATABASE_URL=postgres://…neon.tech/db            → Neon serverless driver (WebSocket over 443;
 *                                                      works on Vercel and behind firewalls that
 *                                                      block 5432). Force with DATABASE_DRIVER=neon|pg.
 *   DATABASE_URL=pglite://.data/pglite               → PGlite persisted to that directory
 *   DATABASE_URL=pglite://memory                     → PGlite in-memory (tests)
 *
 * Only `src/services`, `src/lib`, `src/worker`, `scripts` and tests may import this module.
 */

export type Db = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;
export type Tx = PgTransaction<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;
export type DbOrTx = Db | Tx;

type Driver =
  | { kind: "pg"; db: Db; close: () => Promise<void> }
  | { kind: "neon"; db: Db; close: () => Promise<void> }
  | { kind: "pglite"; db: Db; close: () => Promise<void> };

// The promise lives on globalThis: Next.js compiles instrumentation, route handlers and server
// components into separate module graphs, and PGlite must be opened exactly once per process.
const G = globalThis as unknown as { __rrDriver?: Promise<Driver> | null };

/** Locate ./drizzle whether the process runs from the project root or a parent directory. */
function resolveMigrationsFolder(): string {
  const candidates = [resolve(process.cwd(), "drizzle"), resolve(process.cwd(), "revenuerecover-ai", "drizzle"), resolve(__dirname, "../../drizzle"), resolve(__dirname, "../../../drizzle")];
  return candidates.find((c) => existsSync(c)) ?? "drizzle";
}

async function createDriver(): Promise<Driver> {
  const url = env().DATABASE_URL;

  if (url.startsWith("pglite://")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const target = url.slice("pglite://".length);
    let client;
    if (target === "memory" || target === "") {
      client = new PGlite();
    } else {
      const { mkdirSync, existsSync, rmSync } = await import("node:fs");
      const { join } = await import("node:path");
      mkdirSync(target, { recursive: true });
      // PGlite is single-process by design (enforced above via globalThis). A postmaster.pid left
      // behind by a crash would otherwise make Postgres abort on open.
      const stale = join(target, "postmaster.pid");
      if (existsSync(stale)) rmSync(stale, { force: true });
      client = new PGlite(target);
    }
    await client.waitReady;
    const db = drizzle(client, { schema }) as unknown as Db;
    // PGlite is a development/test convenience: keep it self-healing by applying migrations on
    // first connect. Production (node-postgres) migrations are an explicit deploy step.
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(db as any, { migrationsFolder: resolveMigrationsFolder() });
    return { kind: "pglite", db, close: () => client.close() };
  }

  const driverPref = env().DATABASE_DRIVER;
  const useNeon = driverPref === "neon" || (driverPref === "auto" && /\.neon\.tech(:\d+)?\//.test(url));
  if (useNeon) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    // Uses the global WebSocket (Node ≥ 22, which this project requires).
    const pool = new Pool({ connectionString: url, max: 10 });
    const db = drizzle(pool, { schema }) as unknown as Db;
    return { kind: "neon", db, close: () => pool.end() };
  }

  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({
    connectionString: url,
    max: 10,
    ssl: env().DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  });
  const db = drizzle(pool, { schema }) as unknown as Db;
  return { kind: "pg", db, close: () => pool.end() };
}

export async function getDriver(): Promise<Driver> {
  if (!G.__rrDriver) {
    G.__rrDriver = createDriver().catch((err) => {
      G.__rrDriver = null;
      throw err;
    });
  }
  return G.__rrDriver;
}

export async function getDb(): Promise<Db> {
  return (await getDriver()).db;
}

/** Close the connection (graceful shutdown, test teardown). */
export async function closeDb(): Promise<void> {
  if (!G.__rrDriver) return;
  const d = await G.__rrDriver;
  G.__rrDriver = null;
  await d.close();
}

/** Run schema migrations from ./drizzle against the active driver. */
export async function runMigrations(migrationsFolder = resolveMigrationsFolder()): Promise<void> {
  const driver = await getDriver();
  if (driver.kind === "pglite") {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(driver.db as any, { migrationsFolder });
  } else if (driver.kind === "neon") {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(driver.db as any, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(driver.db as any, { migrationsFolder });
  }
}

export { schema };
