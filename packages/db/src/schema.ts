import {
  CARBON_ACTION_KINDS,
  CARBON_CATEGORIES,
  CARBON_METRICS,
  CARBON_SOURCES,
  DONOR_TYPES,
  FINANCE_CATEGORIES,
  FINANCE_PROJECTS,
  FINANCE_TYPES,
  NEWS_STATUSES,
  NEWS_VISIBILITIES,
  PARTY_KINDS,
  PAYMENT_METHODS,
  POSITION_AREAS,
  REIMBURSEMENT_STATUSES,
  TEAM_CATEGORIES,
  TEAM_ROLES,
} from "./options";
import { boolean, date, doublePrecision, index, integer, jsonb, primaryKey, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

export const carbonSourceEnum = pgEnum("carbon_source", CARBON_SOURCES);
export const carbonMetricEnum = pgEnum("carbon_metric", CARBON_METRICS);
export const carbonActionKindEnum = pgEnum("carbon_action_kind", CARBON_ACTION_KINDS);
export const carbonCategoryEnum = pgEnum("carbon_category", CARBON_CATEGORIES);
export const financeTypeEnum = pgEnum("finance_type", FINANCE_TYPES);
export const financeCategoryEnum = pgEnum("finance_category", FINANCE_CATEGORIES);
export const positionAreaEnum = pgEnum("position_area", POSITION_AREAS);
export const newsStatusEnum = pgEnum("news_status", NEWS_STATUSES);
export const newsVisibilityEnum = pgEnum("news_visibility", NEWS_VISIBILITIES);
export const partyKindEnum = pgEnum("party_kind", PARTY_KINDS);
export const donorTypeEnum = pgEnum("donor_type", DONOR_TYPES);
export const paymentMethodEnum = pgEnum("payment_method", PAYMENT_METHODS);
export const financeProjectEnum = pgEnum("finance_project", FINANCE_PROJECTS);
export const reimbursementStatusEnum = pgEnum("reimbursement_status", REIMBURSEMENT_STATUSES);

export const teamCategoryEnum = pgEnum("team_category", TEAM_CATEGORIES);
export const teamRoleEnum = pgEnum("team_role", TEAM_ROLES);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** People shown on the team page. Name, picture, bio and socials are read from their Osthelia account. */
export const teamMembers = pgTable("team_members", {
  /** Osthelia ID account. */
  userId: text("user_id").primaryKey(),
  category: teamCategoryEnum("category").notNull(),
  roles: teamRoleEnum("roles").array().notNull(),
  ...timestamps,
});

export const sponsors = pgTable("sponsors", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  href: text("href").notNull(),
  logo: text("logo"),
  description: text("description").notNull().default(""),
  position: integer("position").notNull().default(0),
  ...timestamps,
});

/** Providers the association pays and donors it receives money from. Shared by every finance entry. */
export const parties = pgTable("parties", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: partyKindEnum("kind").notNull(),
  /** Full display name. Derived from first and last name for individuals. */
  name: text("name").notNull(),
  /** Individual donors only. */
  firstName: text("first_name"),
  lastName: text("last_name"),
  /** Individual donors only: shown publicly instead of the first name and last initial. */
  nickname: text("nickname"),
  /** Donors only. */
  donorType: donorTypeEnum("donor_type"),
  website: text("website"),
  email: text("email"),
  /** Postal address, needed on a tax receipt. */
  address: text("address"),
  /** SIRET, VAT number or any legal identifier. */
  taxId: text("tax_id"),
  /** Donors only: when false, the public ledger shows the gift as anonymous. */
  showNamePublicly: boolean("show_name_publicly").notNull().default(false),
  ...timestamps,
});

/** Last piece number given per year. It never goes down, so a deleted entry's number is not reused. */
export const pieceCounters = pgTable("piece_counters", {
  year: integer("year").primaryKey(),
  lastSeq: integer("last_seq").notNull(),
});

export const financeEntries = pgTable(
  "finance_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * Internal piece number, assigned automatically from `pieceCounters`: a sequence per year of the document date
     * (or of the payment date without one). Shown as YYYY-NNNN. Never reused after a delete, and an edit keeps it.
     */
    pieceYear: integer("piece_year"),
    pieceSeq: integer("piece_seq"),
    /** Payment date, the one used by the ledger. */
    date: date("date", { mode: "string" }).notNull(),
    type: financeTypeEnum("type").notNull(),
    category: financeCategoryEnum("category").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    /** Always positive, in euro cents to avoid float drift. Tax included. */
    amountCents: integer("amount_cents").notNull(),
    /** Legacy public receipt link, replaced by the stored receipt files. */
    sourceUrl: text("source_url"),

    /** Provider or donor of the entry. Set null when the party is deleted, the name below is kept. */
    partyId: uuid("party_id").references(() => parties.id, { onDelete: "set null" }),
    /** Free text counterparty, used when there is no party. */
    counterpartyName: text("counterparty_name"),
    paymentMethod: paymentMethodEnum("payment_method"),
    project: financeProjectEnum("project"),

    /** Invoice or receipt number, and its own date. */
    documentNumber: text("document_number"),
    documentDate: date("document_date", { mode: "string" }),
    /** VAT included in the amount, in cents. */
    vatCents: integer("vat_cents"),
    /** Original amount when it was not paid in euros. */
    originalCurrency: text("original_currency"),
    originalAmountCents: integer("original_amount_cents"),

    /** Expenses advanced by a member. */
    advancedBy: text("advanced_by"),
    reimbursementStatus: reimbursementStatusEnum("reimbursement_status").notNull().default("none"),
    /** Donations: number of the issued tax receipt (Cerfa). */
    taxReceiptNumber: text("tax_receipt_number").unique(),

    /** Full receipt (private) and its anonymized copy (public), as stored file ids. */
    receiptFileId: text("receipt_file_id"),
    receiptPublicFileId: text("receipt_public_file_id"),
    receiptName: text("receipt_name"),
    receiptMime: text("receipt_mime"),
    receiptPublicMime: text("receipt_public_mime"),
    /** SHA-256 of the full receipt, proves it was not altered. */
    receiptHash: text("receipt_hash"),
    ...timestamps,
  },
  (table) => [unique("finance_entries_piece_unique").on(table.pieceYear, table.pieceSeq)],
);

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

/** News written by the association, in English only. `content` is HTML from the editor. */
export const news = pgTable(
  "news",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Built from the title when the article is created, then kept so links never break. */
    slug: text("slug").notNull().unique(),
    status: newsStatusEnum("status").notNull().default("draft"),
    visibility: newsVisibilityEnum("visibility").notNull().default("public"),
    /** Only a public published article can be featured on the home page. */
    showOnHome: boolean("show_on_home").notNull().default(false),
    /** Set the first time the article is published. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull(),
    content: text("content").notNull(),
    ...timestamps,
  },
  (table) => [index("news_listing_idx").on(table.status, table.visibility, table.publishedAt)],
);

/** Raw consumption per hour (per day for provider reports). Emissions are computed on read, so a factor can be corrected later. */
export const carbonUsage = pgTable(
  "carbon_usage",
  {
    source: carbonSourceEnum("source").notNull(),
    metric: carbonMetricEnum("metric").notNull(),
    /** Instance, volume, bucket or "service/model". */
    resourceKey: text("resource_key").notNull(),
    label: text("label").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    quantity: doublePrecision("quantity").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.source, table.metric, table.resourceKey, table.periodStart] }),
    index("carbon_usage_period_idx").on(table.periodStart),
  ],
);

/** Carbon figure printed by a provider on an invoice, spread evenly over the days it covers. */
export const carbonInvoices = pgTable("carbon_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: carbonSourceEnum("source").notNull(),
  category: carbonCategoryEnum("category").notNull().default("reported"),
  label: text("label").notNull(),
  periodFrom: date("period_from", { mode: "string" }).notNull(),
  periodTo: date("period_to", { mode: "string" }).notNull(),
  kilograms: doublePrecision("kilograms").notNull(),
  ...timestamps,
});

/** Grams of CO2e per unit of a metric. A factor without a source applies to every source that has none of its own. */
export const carbonFactors = pgTable(
  "carbon_factors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: carbonSourceEnum("source"),
    metric: carbonMetricEnum("metric").notNull(),
    grams: doublePrecision("grams").notNull(),
    validFrom: date("valid_from", { mode: "string" }).notNull(),
    reference: text("reference").notNull(),
    ...timestamps,
  },
  (table) => [unique("carbon_factors_unique").on(table.source, table.metric, table.validFrom).nullsNotDistinct()],
);

/** What a provider does about its footprint. */
export const carbonActions = pgTable("carbon_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: carbonSourceEnum("source").notNull(),
  kind: carbonActionKindEnum("kind").notNull(),
  /** Offsets only: share of the emissions compensated, 200 means twice over. */
  percent: doublePrecision("percent"),
  validFrom: date("valid_from", { mode: "string" }).notNull(),
  /** Empty while the action is ongoing. */
  validTo: date("valid_to", { mode: "string" }),
  titleFr: text("title_fr").notNull(),
  titleEn: text("title_en").notNull(),
  /** The other languages, by locale. A missing one shows the English title. */
  titleTranslations: jsonb("title_translations").$type<Record<string, string>>().notNull().default({}),
  url: text("url").notNull(),
  ...timestamps,
});

/** Anonymous daily totals sent by our sites. `visits` are real visitors, `bots` are counted apart. */
export const carbonVisits = pgTable(
  "carbon_visits",
  {
    service: text("service").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    visits: integer("visits").notNull(),
    bots: integer("bots").notNull().default(0),
    ...timestamps,
  },
  (table) => [primaryKey({ columns: [table.service, table.day] })],
);

/** One row per visitor and day of this site, only kept until the day is counted. */
export const visitHashes = pgTable(
  "visit_hashes",
  {
    day: date("day", { mode: "string" }).notNull(),
    /** Keyed hash of the day, address and browser, neither can be read back. */
    hash: text("hash").notNull(),
    bot: boolean("bot").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.hash] })],
);

/** A date marked on the public evolution chart, such as a project launch. */
export const carbonMilestones = pgTable("carbon_milestones", {
  id: uuid("id").primaryKey().defaultRandom(),
  day: date("day", { mode: "string" }).notNull(),
  titleFr: text("title_fr").notNull(),
  titleEn: text("title_en").notNull(),
  /** The other languages, by locale. A missing one shows the English title. */
  titleTranslations: jsonb("title_translations").$type<Record<string, string>>().notNull().default({}),
  ...timestamps,
});

/** Last value of a counter that only grows, to measure what was added since. */
export const carbonCounters = pgTable("carbon_counters", {
  name: text("name").primaryKey(),
  value: doublePrecision("value").notNull(),
});

/** State of each collector: how far it got, and why the last run failed. */
export const carbonCollectors = pgTable("carbon_collectors", {
  name: text("name").primaryKey(),
  coveredUntil: timestamp("covered_until", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull(),
  error: text("error"),
});

export type CarbonFactorRow = typeof carbonFactors.$inferSelect;
export type CarbonInvoiceRow = typeof carbonInvoices.$inferSelect;
export type CarbonMilestoneRow = typeof carbonMilestones.$inferSelect;
export type CarbonActionRow = typeof carbonActions.$inferSelect;
export type CarbonCollectorRow = typeof carbonCollectors.$inferSelect;
export type TeamMemberRow = typeof teamMembers.$inferSelect;
export type SponsorRow = typeof sponsors.$inferSelect;
export type NewsRow = typeof news.$inferSelect;
export type PositionRow = typeof positions.$inferSelect;
export type FinanceEntryRow = typeof financeEntries.$inferSelect;
export type PartyRow = typeof parties.$inferSelect;
