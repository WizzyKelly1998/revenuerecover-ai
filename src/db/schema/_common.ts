import { timestamp, uuid } from "drizzle-orm/pg-core";

/** Primary key column used by every table. */
export const id = () => uuid("id").primaryKey().defaultRandom();

/** created_at / updated_at pair. updated_at is maintained by the service layer. */
export const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const softDelete = () => ({
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
