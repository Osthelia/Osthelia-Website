// Single source of truth for the enum values, shared by the database schema, the validators and the forms.
export const FINANCE_TYPES = ["income", "expense"] as const;
export const FINANCE_CATEGORIES = ["infrastructure", "software", "donation"] as const;

export const POSITION_AREAS = ["development", "design", "communication", "editorial", "community"] as const;

/** A draft is only visible in the dashboard. An unlisted article is readable by its link but never listed. */
export const NEWS_STATUSES = ["draft", "published"] as const;
export const NEWS_VISIBILITIES = ["public", "unlisted"] as const;

/** A party is someone the association pays (provider) or receives money from (donor). */
export const PARTY_KINDS = ["provider", "donor"] as const;
export const DONOR_TYPES = ["individual", "company"] as const;

export const PAYMENT_METHODS = ["card", "transfer", "direct_debit", "cash", "cheque", "paypal", "account_balance", "other"] as const;

/** Paid from a balance topped up earlier (prepaid credit): shown in the ledger, never counted again in the totals. */
export const ACCOUNT_BALANCE_METHOD = "account_balance" satisfies (typeof PAYMENT_METHODS)[number];

/** Projects an entry can be attached to. "association" covers shared costs. */
export const FINANCE_PROJECTS = ["association", "gc-stats", "gc-scouting", "playora"] as const;

/** Money advanced by a member and paid back later. */
export const REIMBURSEMENT_STATUSES = ["none", "pending", "reimbursed"] as const;

/** Foreign currencies an entry can be originally paid in (the ledger itself is in euros). */
export const FOREIGN_CURRENCIES = ["USD", "GBP", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "JPY"] as const;

export type NewsStatusValue = (typeof NEWS_STATUSES)[number];
export type NewsVisibilityValue = (typeof NEWS_VISIBILITIES)[number];
export type PositionAreaValue = (typeof POSITION_AREAS)[number];
export type FinanceTypeValue = (typeof FINANCE_TYPES)[number];
export type FinanceCategoryValue = (typeof FINANCE_CATEGORIES)[number];
export type PartyKindValue = (typeof PARTY_KINDS)[number];
export type DonorTypeValue = (typeof DONOR_TYPES)[number];
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];
export type FinanceProjectValue = (typeof FINANCE_PROJECTS)[number];
export type ReimbursementStatusValue = (typeof REIMBURSEMENT_STATUSES)[number];
export type ForeignCurrencyValue = (typeof FOREIGN_CURRENCIES)[number];

export const CARBON_SOURCES = ["infomaniak", "exoscale", "ovh", "hetzner", "bunny", "anthropic"] as const;
/** `co2_g` is a figure the provider computed itself, the other metrics are raw quantities that need a factor. */
export const CARBON_METRICS = [
  "vcpu_hour",
  "ram_gb_hour",
  "storage_gb_hour",
  "llm_input_token",
  "llm_cached_token",
  "llm_output_token",
  "co2_g",
  "instance_hour",
  "load_balancer_hour",
  "network_gb",
  "drive_gb_hour",
] as const;
/** Kind of use shown to readers. `suite` is kSuite (mail, drive), `reported` a provider figure that names none. */
export const CARBON_CATEGORIES = ["compute", "storage", "network", "ai", "suite", "reported"] as const;
export type CarbonCategoryValue = (typeof CARBON_CATEGORIES)[number];
export type CarbonSourceValue = (typeof CARBON_SOURCES)[number];
export type CarbonMetricValue = (typeof CARBON_METRICS)[number];

/** Groups of the team page, in display order. */
export const TEAM_CATEGORIES = ["executive", "tech", "communication", "design", "esport"] as const;
export type TeamCategoryValue = (typeof TEAM_CATEGORIES)[number];

/** Display roles of the team page, most senior first. */
export const TEAM_ROLES = [
  "president",
  "coPresident",
  "leadTech",
  "leadCommunication",
  "leadGraphicDesign",
  "leadValorant",
  "leadLol",
  "developer",
  "communityManager",
  "graphicDesign",
  "valorantEditor",
  "lolEditor",
] as const;
export type TeamRoleValue = (typeof TEAM_ROLES)[number];

/** Only an offset is deducted: renewable power and heat reuse are already in the factors or cannot be quantified. */
export const CARBON_ACTION_KINDS = ["offset", "renewable", "heat", "other"] as const;
export type CarbonActionKindValue = (typeof CARBON_ACTION_KINDS)[number];
