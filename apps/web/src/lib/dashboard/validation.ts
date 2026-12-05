import {
  FINANCE_CATEGORIES,
  FINANCE_TYPES,
  POSITION_AREAS,
  type FinanceCategoryValue,
  type FinanceTypeValue,
  type PositionAreaValue,
} from "@osthelia/db/options";

/** Error codes, translated under `dashboard.errors` in the messages. */
export type ErrorCode = "required" | "tooLong" | "invalidUrl" | "invalidChoice" | "invalidAmount" | "invalidDate" | "invalidSlug" | "duplicate";

export type FieldErrors<K extends string = string> = Partial<Record<K, ErrorCode>>;
export type Validation<V, K extends string> = { ok: true; value: V } | { ok: false; errors: FieldErrors<K> };

const NAME_MAX = 100;
const LABEL_MAX = 200;
const DESCRIPTION_MAX = 500;
const POSITION_DESCRIPTION_MAX = 3000;
const URL_MAX = 500;
const AMOUNT_MAX_CENTS = 100_000_000;

/** Reads an untrusted value as a trimmed string. */
export function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function checkText(errors: FieldErrors, key: string, value: string, max: number, required: boolean) {
  if (!value) {
    if (required) errors[key] = "required";
  } else if (value.length > max) errors[key] = "tooLong";
}

function checkUrl(errors: FieldErrors, key: string, value: string, required: boolean) {
  if (!value) {
    if (required) errors[key] = "required";
  } else if (value.length > URL_MAX) errors[key] = "tooLong";
  else if (!isHttpUrl(value)) errors[key] = "invalidUrl";
}

function oneOf<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

// Sponsors

export type SponsorInput = { name: string; href: string; logo: string; description: string };
export type SponsorValue = { name: string; href: string; logo: string | null; description: string };
export type SponsorErrorKey = "name" | "href" | "logo" | "description";

export function validateSponsor(raw: Partial<SponsorInput>): Validation<SponsorValue, SponsorErrorKey> {
  const errors: FieldErrors<SponsorErrorKey> = {};
  const name = str(raw.name);
  const href = str(raw.href);
  const logo = str(raw.logo);
  const description = str(raw.description);

  checkText(errors, "name", name, NAME_MAX, true);
  if (name && !slugify(name)) errors.name = "invalidSlug";
  checkUrl(errors, "href", href, true);
  checkUrl(errors, "logo", logo, false);
  checkText(errors, "description", description, DESCRIPTION_MAX, true);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, href, logo: logo || null, description } };
}

// Positions

export type PositionInput = { area: string; isOpen: boolean; title: string; description: string };
export type PositionValue = { area: PositionAreaValue; isOpen: boolean; title: string; description: string };
export type PositionErrorKey = "area" | "title" | "description";

export const EMPTY_POSITION: PositionInput = { area: "", isOpen: true, title: "", description: "" };

export function validatePosition(raw: Partial<PositionInput>): Validation<PositionValue, PositionErrorKey> {
  const errors: FieldErrors<PositionErrorKey> = {};
  const area = str(raw.area);
  const title = str(raw.title);
  const description = str(raw.description);

  if (!oneOf(POSITION_AREAS, area)) errors.area = area ? "invalidChoice" : "required";
  checkText(errors, "title", title, NAME_MAX, true);
  checkText(errors, "description", description, POSITION_DESCRIPTION_MAX, true);

  if (Object.keys(errors).length > 0 || !oneOf(POSITION_AREAS, area)) return { ok: false, errors };
  return { ok: true, value: { area, isOpen: typeof raw.isOpen === "boolean" ? raw.isOpen : true, title, description } };
}

// Finance entries

export type FinanceInput = {
  date: string;
  type: string;
  category: string;
  label: string;
  description: string;
  /** Euros as typed, "12,50" and "12.5" are both accepted. */
  amount: string;
  sourceUrl: string;
};

export type FinanceValue = {
  date: string;
  type: FinanceTypeValue;
  category: FinanceCategoryValue;
  label: string;
  description: string | null;
  amountCents: number;
  sourceUrl: string | null;
};

export type FinanceErrorKey = keyof FinanceInput;

/** "12,50" to 1250. Null when the text is not a positive amount with at most two decimals. */
export function parseAmountToCents(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= AMOUNT_MAX_CENTS ? cents : null;
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function validateFinanceEntry(raw: Partial<FinanceInput>): Validation<FinanceValue, FinanceErrorKey> {
  const errors: FieldErrors<FinanceErrorKey> = {};
  const date = str(raw.date);
  const type = str(raw.type);
  const category = str(raw.category);
  const label = str(raw.label);
  const description = str(raw.description);
  const amount = str(raw.amount);
  const sourceUrl = str(raw.sourceUrl);

  if (!date) errors.date = "required";
  else if (!isRealDate(date)) errors.date = "invalidDate";
  if (!oneOf(FINANCE_TYPES, type)) errors.type = type ? "invalidChoice" : "required";
  if (!oneOf(FINANCE_CATEGORIES, category)) errors.category = category ? "invalidChoice" : "required";
  checkText(errors, "label", label, LABEL_MAX, true);
  checkText(errors, "description", description, DESCRIPTION_MAX, false);
  const amountCents = parseAmountToCents(amount);
  if (!amount) errors.amount = "required";
  else if (amountCents === null) errors.amount = "invalidAmount";
  checkUrl(errors, "sourceUrl", sourceUrl, false);

  if (Object.keys(errors).length > 0 || amountCents === null) return { ok: false, errors };
  return {
    ok: true,
    value: {
      date,
      type: type as FinanceTypeValue,
      category: category as FinanceCategoryValue,
      label,
      description: description || null,
      amountCents,
      sourceUrl: sourceUrl || null,
    },
  };
}
