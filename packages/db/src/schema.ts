import { FINANCE_CATEGORIES, FINANCE_TYPES, POSITION_AREAS } from "./options";
import { boolean, date, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const financeTypeEnum = pgEnum("finance_type", FINANCE_TYPES);
export const financeCategoryEnum = pgEnum("finance_category", FINANCE_CATEGORIES);
export const positionAreaEnum = pgEnum("position_area", POSITION_AREAS);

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

/** Volunteer positions listed on the recruitment page. */
export const positions = pgTable("positions", {
  id: uuid("id").primaryKey().defaultRandom(),
  area: positionAreaEnum("area").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  /** Closed positions stay in the dashboard but are hidden from the public page. */
  isOpen: boolean("is_open").notNull().default(true),
  position: integer("position").notNull().default(0),
  ...timestamps,
});

export type SponsorRow = typeof sponsors.$inferSelect;
export type PositionRow = typeof positions.$inferSelect;
export type FinanceEntryRow = typeof financeEntries.$inferSelect;
