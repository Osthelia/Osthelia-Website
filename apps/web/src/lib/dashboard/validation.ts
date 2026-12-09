import { checkImageFile, LOGO_MIMES } from "@/lib/cdn/catalog";
import { hasNewsContent } from "@/lib/news-content";
import {
  DONOR_TYPES,
  FINANCE_CATEGORIES,
  FINANCE_PROJECTS,
  FINANCE_TYPES,
  FOREIGN_CURRENCIES,
  NEWS_STATUSES,
  NEWS_VISIBILITIES,
  PARTY_KINDS,
  PAYMENT_METHODS,
  POSITION_AREAS,
  REIMBURSEMENT_STATUSES,
  type DonorTypeValue,
  type FinanceCategoryValue,
  type FinanceProjectValue,
  type FinanceTypeValue,
  type NewsStatusValue,
  type NewsVisibilityValue,
  type PartyKindValue,
  type PaymentMethodValue,
  type PositionAreaValue,
  type ReimbursementStatusValue,
} from "@osthelia/db/options";

/** Error codes, translated under `dashboard.errors` in the messages. */
export type ErrorCode =
  | "required"
  | "tooLong"
  | "invalidUrl"
  | "invalidChoice"
  | "invalidAmount"
  | "invalidDate"
  | "invalidSlug"
  | "invalidEmail"
  | "duplicate"
  | "vatTooHigh"
  | "currencyPair"
  | "needsAdvancer"
  | "invalidFileType"
  | "fileTooLarge"
  | "notAnonymized"
  | "uploadFailed"
  | "invalidImage"
  | "invalidLogo"
  | "logoTooSmall"
  | "logoUploadFailed"
  | "imageUploadFailed"
  | "cdnUnavailable";

export type FieldErrors<K extends string = string> = Partial<Record<K, ErrorCode>>;
export type Validation<V, K extends string> = { ok: true; value: V } | { ok: false; errors: FieldErrors<K> };

const NAME_MAX = 100;
const LABEL_MAX = 200;
const DESCRIPTION_MAX = 500;
const POSITION_DESCRIPTION_MAX = 3000;
const URL_MAX = 500;
const AMOUNT_MAX_CENTS = 100_000_000;
const CODE_MAX = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export function oneOf<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

// Sponsors

export type SponsorInput = { name: string; href: string; logo: File | null; removeLogo: boolean; description: string };
export type SponsorValue = { name: string; href: string; description: string };
export type SponsorErrorKey = "name" | "href" | "logo" | "description";

export function validateSponsor(raw: Partial<SponsorInput>): Validation<SponsorValue, SponsorErrorKey> {
  const errors: FieldErrors<SponsorErrorKey> = {};
  const name = str(raw.name);
  const href = str(raw.href);
  const description = str(raw.description);

  checkText(errors, "name", name, NAME_MAX, true);
  if (name && !slugify(name)) errors.name = "invalidSlug";
  checkUrl(errors, "href", href, true);
  if (raw.logo) {
    const error = checkImageFile(raw.logo, LOGO_MIMES, "invalidLogo");
    if (error) errors.logo = error;
  }
  checkText(errors, "description", description, DESCRIPTION_MAX, true);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, href, description } };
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

// News

const NEWS_TITLE_MAX = 150;
const NEWS_EXCERPT_MAX = 300;
const NEWS_CONTENT_MAX = 60000;

/** Articles are written in English only. Content is HTML from the editor. */
export type NewsInput = { status: string; visibility: string; showOnHome: boolean; title: string; excerpt: string; content: string };
export type NewsValue = { status: NewsStatusValue; visibility: NewsVisibilityValue; showOnHome: boolean; title: string; excerpt: string; content: string };
export type NewsErrorKey = "status" | "visibility" | "title" | "excerpt" | "content";

export const EMPTY_NEWS: NewsInput = { status: "draft", visibility: "public", showOnHome: true, title: "", excerpt: "", content: "" };

export function validateNews(raw: Partial<NewsInput>): Validation<NewsValue, NewsErrorKey> {
  const errors: FieldErrors<NewsErrorKey> = {};
  const status = str(raw.status);
  const visibility = str(raw.visibility);
  const title = str(raw.title);
  const excerpt = str(raw.excerpt);
  const content = str(raw.content);

  if (!oneOf(NEWS_STATUSES, status)) errors.status = status ? "invalidChoice" : "required";
  if (!oneOf(NEWS_VISIBILITIES, visibility)) errors.visibility = visibility ? "invalidChoice" : "required";
  checkText(errors, "title", title, NEWS_TITLE_MAX, true);
  if (title && !slugify(title)) errors.title = "invalidSlug";
  checkText(errors, "excerpt", excerpt, NEWS_EXCERPT_MAX, true);
  // The editor sends HTML, which is empty text or a bare paragraph when nothing is written.
  checkText(errors, "content", hasNewsContent(content) ? content : "", NEWS_CONTENT_MAX, true);

  if (Object.keys(errors).length > 0 || !oneOf(NEWS_STATUSES, status) || !oneOf(NEWS_VISIBILITIES, visibility)) return { ok: false, errors };
  // An unlisted article is never listed, so it cannot be featured on the home page either.
  return { ok: true, value: { status, visibility, showOnHome: visibility === "public" && raw.showOnHome === true, title, excerpt, content } };
}

// Parties (providers and donors)

export type PartyInput = {
  kind: string;
  name: string;
  firstName: string;
  lastName: string;
  nickname: string;
  donorType: string;
  website: string;
  email: string;
  address: string;
  taxId: string;
  showNamePublicly: boolean;
};

export type PartyValue = {
  kind: PartyKindValue;
  name: string;
  firstName: string | null;
  lastName: string | null;
  nickname: string | null;
  donorType: DonorTypeValue | null;
  website: string | null;
  email: string | null;
  address: string | null;
  taxId: string | null;
  showNamePublicly: boolean;
};

export type PartyErrorKey = Exclude<keyof PartyInput, "showNamePublicly">;

export const EMPTY_PARTY: PartyInput = {
  kind: "",
  name: "",
  firstName: "",
  lastName: "",
  nickname: "",
  donorType: "",
  website: "",
  email: "",
  address: "",
  taxId: "",
  showNamePublicly: false,
};

export function validateParty(raw: Partial<PartyInput>): Validation<PartyValue, PartyErrorKey> {
  const errors: FieldErrors<PartyErrorKey> = {};
  const kind = str(raw.kind);
  const donorType = str(raw.donorType);
  const firstName = str(raw.firstName);
  const lastName = str(raw.lastName);
  const nickname = str(raw.nickname);
  const website = str(raw.website);
  const email = str(raw.email);
  const address = str(raw.address);
  const taxId = str(raw.taxId);

  if (!oneOf(PARTY_KINDS, kind)) errors.kind = kind ? "invalidChoice" : "required";
  const isDonor = kind === "donor";
  if (isDonor && !oneOf(DONOR_TYPES, donorType)) errors.donorType = donorType ? "invalidChoice" : "required";
  // Individuals are named by first and last name, everyone else by a single name.
  const isIndividual = isDonor && donorType === "individual";
  if (isIndividual) {
    checkText(errors, "firstName", firstName, NAME_MAX, true);
    checkText(errors, "lastName", lastName, NAME_MAX, true);
    checkText(errors, "nickname", nickname, NAME_MAX, false);
  } else checkText(errors, "name", str(raw.name), NAME_MAX, true);
  const name = isIndividual ? `${firstName} ${lastName}` : str(raw.name);
  checkUrl(errors, "website", website, false);
  if (email && email.length > NAME_MAX) errors.email = "tooLong";
  else if (email && !EMAIL.test(email)) errors.email = "invalidEmail";
  checkText(errors, "address", address, DESCRIPTION_MAX, false);
  checkText(errors, "taxId", taxId, CODE_MAX, false);

  if (Object.keys(errors).length > 0 || !oneOf(PARTY_KINDS, kind)) return { ok: false, errors };
  return {
    ok: true,
    value: {
      kind,
      name,
      firstName: isIndividual ? firstName : null,
      lastName: isIndividual ? lastName : null,
      nickname: isIndividual ? nickname || null : null,
      donorType: isDonor && oneOf(DONOR_TYPES, donorType) ? donorType : null,
      website: website || null,
      email: email || null,
      address: address || null,
      taxId: taxId || null,
      // Only donors can be named publicly, a provider is always shown.
      showNamePublicly: isDonor && raw.showNamePublicly === true,
    },
  };
}

// Finance entries

export type FinanceInput = {
  date: string;
  type: string;
  category: string;
  label: string;
  description: string;
  /** Euros as typed, "12,50" and "12.5" are both accepted. Tax included. */
  amount: string;
  partyId: string;
  counterpartyName: string;
  paymentMethod: string;
  project: string;
  documentNumber: string;
  documentDate: string;
  /** VAT included in the amount, in euros as typed. */
  vat: string;
  originalCurrency: string;
  originalAmount: string;
  advancedBy: string;
  reimbursementStatus: string;
  taxReceiptNumber: string;
};

export type FinanceValue = {
  date: string;
  type: FinanceTypeValue;
  category: FinanceCategoryValue;
  label: string;
  description: string | null;
  amountCents: number;
  partyId: string | null;
  counterpartyName: string | null;
  paymentMethod: PaymentMethodValue;
  project: FinanceProjectValue;
  documentNumber: string | null;
  documentDate: string | null;
  vatCents: number | null;
  originalCurrency: string | null;
  originalAmountCents: number | null;
  advancedBy: string | null;
  reimbursementStatus: ReimbursementStatusValue;
  taxReceiptNumber: string | null;
};

/** The receipt files are checked apart from the text fields, hence the extra key. */
export type FinanceErrorKey = keyof FinanceInput | "receipt";

export const EMPTY_FINANCE: FinanceInput = {
  date: "",
  type: "",
  category: "",
  label: "",
  description: "",
  amount: "",
  partyId: "",
  counterpartyName: "",
  paymentMethod: "",
  project: "association",
  documentNumber: "",
  documentDate: "",
  vat: "",
  originalCurrency: "",
  originalAmount: "",
  advancedBy: "",
  reimbursementStatus: "none",
  taxReceiptNumber: "",
};

/** "12,50" to 1250. Null when the text is not an amount with at most two decimals, zero only when allowed. */
export function parseAmountToCents(text: string, allowZero = false): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return (allowZero ? cents >= 0 : cents > 0) && cents <= AMOUNT_MAX_CENTS ? cents : null;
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
  const partyId = str(raw.partyId);
  const counterpartyName = str(raw.counterpartyName);
  const paymentMethod = str(raw.paymentMethod);
  const project = str(raw.project);
  const documentNumber = str(raw.documentNumber);
  const documentDate = str(raw.documentDate);
  const vat = str(raw.vat);
  const originalCurrency = str(raw.originalCurrency);
  const originalAmount = str(raw.originalAmount);
  const advancedBy = str(raw.advancedBy);
  const reimbursementStatus = str(raw.reimbursementStatus) || "none";
  const taxReceiptNumber = str(raw.taxReceiptNumber);

  if (!date) errors.date = "required";
  else if (!isRealDate(date)) errors.date = "invalidDate";
  if (!oneOf(FINANCE_TYPES, type)) errors.type = type ? "invalidChoice" : "required";
  if (!oneOf(FINANCE_CATEGORIES, category)) errors.category = category ? "invalidChoice" : "required";
  checkText(errors, "label", label, LABEL_MAX, true);
  checkText(errors, "description", description, DESCRIPTION_MAX, false);

  const amountCents = parseAmountToCents(amount);
  if (!amount) errors.amount = "required";
  else if (amountCents === null) errors.amount = "invalidAmount";

  // A listed party or a free text name, one of the two is needed.
  if (partyId && !UUID.test(partyId)) errors.partyId = "invalidChoice";
  else if (!partyId && !counterpartyName) errors.partyId = "required";
  checkText(errors, "counterpartyName", counterpartyName, NAME_MAX, false);

  if (!oneOf(PAYMENT_METHODS, paymentMethod)) errors.paymentMethod = paymentMethod ? "invalidChoice" : "required";
  if (!oneOf(FINANCE_PROJECTS, project)) errors.project = project ? "invalidChoice" : "required";

  checkText(errors, "documentNumber", documentNumber, CODE_MAX, false);
  if (documentDate && !isRealDate(documentDate)) errors.documentDate = "invalidDate";

  const vatCents = vat ? parseAmountToCents(vat, true) : null;
  if (vat && vatCents === null) errors.vat = "invalidAmount";
  else if (vatCents !== null && amountCents !== null && vatCents > amountCents) errors.vat = "vatTooHigh";

  // The original amount and its currency only make sense together.
  const originalCents = originalAmount ? parseAmountToCents(originalAmount) : null;
  if (originalCurrency && !oneOf(FOREIGN_CURRENCIES, originalCurrency)) errors.originalCurrency = "invalidChoice";
  else if (originalAmount && originalCents === null) errors.originalAmount = "invalidAmount";
  else if (originalCurrency && !originalAmount) errors.originalAmount = "currencyPair";
  else if (originalAmount && !originalCurrency) errors.originalCurrency = "currencyPair";

  // Reimbursement and tax receipts only apply to one direction of money.
  const isExpense = type === "expense";
  const isIncome = type === "income";
  checkText(errors, "advancedBy", advancedBy, NAME_MAX, false);
  if (!oneOf(REIMBURSEMENT_STATUSES, reimbursementStatus)) errors.reimbursementStatus = "invalidChoice";
  else if (isExpense && reimbursementStatus !== "none" && !advancedBy) errors.advancedBy = "needsAdvancer";
  checkText(errors, "taxReceiptNumber", taxReceiptNumber, CODE_MAX, false);

  if (
    Object.keys(errors).length > 0 ||
    amountCents === null ||
    !oneOf(FINANCE_TYPES, type) ||
    !oneOf(FINANCE_CATEGORIES, category) ||
    !oneOf(PAYMENT_METHODS, paymentMethod) ||
    !oneOf(FINANCE_PROJECTS, project) ||
    !oneOf(REIMBURSEMENT_STATUSES, reimbursementStatus)
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      date,
      type,
      category,
      label,
      description: description || null,
      amountCents,
      partyId: partyId || null,
      counterpartyName: partyId ? null : counterpartyName || null,
      paymentMethod,
      project,
      documentNumber: documentNumber || null,
      documentDate: documentDate || null,
      vatCents,
      originalCurrency: originalCents !== null ? originalCurrency : null,
      originalAmountCents: originalCents,
      advancedBy: isExpense ? advancedBy || null : null,
      reimbursementStatus: isExpense ? reimbursementStatus : "none",
      taxReceiptNumber: isIncome ? taxReceiptNumber || null : null,
    },
  };
}
