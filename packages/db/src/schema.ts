import { FINANCE_CATEGORIES, FINANCE_TYPES } from "./options";
import { date, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const financeTypeEnum = pgEnum("finance_type", FINANCE_TYPES);
export const financeCategoryEnum = pgEnum("finance_category", FINANCE_CATEGORIES);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const sponsors = pgTable("sponsors", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  href: text("href").notNull(),
  logo: text("logo"),
  description: text("description").notNull().default(""),
  position: integer("position").notNull().default(0),
  ...timestamps,
});

export const financeEntries = pgTable("finance_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  date: date("date", { mode: "string" }).notNull(),
  type: financeTypeEnum("type").notNull(),
  category: financeCategoryEnum("category").notNull(),
  label: text("label").notNull(),
  description: text("description"),
  /** Always positive, in euro cents to avoid float drift. */
  amountCents: integer("amount_cents").notNull(),
  /** Receipt or invoice link. */
  sourceUrl: text("source_url"),
  ...timestamps,
});

export type SponsorRow = typeof sponsors.$inferSelect;
export type FinanceEntryRow = typeof financeEntries.$inferSelect;
