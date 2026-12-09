import { ACCOUNT_BALANCE_METHOD } from "@osthelia/db/options";

export type FinanceCategory = "infrastructure" | "software" | "donation";

export type FinanceEntry = {
  /** ISO date (YYYY-MM-DD). */
  date: string;
  type: "income" | "expense";
  category: FinanceCategory;
  label: string;
  description?: { fr: string; en: string };
  /** Amount in euros, always positive. */
  amount: number;
  /** Receipt or invoice link. */
  sourceUrl?: string;
};

/** A ledger entry as exposed publicly (page and API), with a single description. */
export type PublicFinanceEntry = Omit<FinanceEntry, "description"> & {
  description?: string;
  /** Who was paid, or who gave (only when they agreed to be named). */
  counterparty?: string;
  /** Anonymized receipt, served by the site. */
  receiptUrl?: string;
  /** Paid from a prepaid balance: listed in the ledger but not counted in the totals. */
  paidFromBalance?: boolean;
};

/** Database row shape needed to build a public entry. */
type FinanceRowLike = {
  id?: string;
  date: string;
  type: FinanceEntry["type"];
  category: FinanceCategory;
  label: string;
  description: string | null;
  amountCents: number;
  sourceUrl: string | null;
  counterpartyName?: string | null;
  paymentMethod?: string | null;
  receiptPublicFileId?: string | null;
  party?: PublicParty | null;
};

type PublicParty = {
  kind: "provider" | "donor";
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  nickname?: string | null;
  showNamePublicly: boolean;
};

/** Public name of an individual: the nickname, else the first name and the initial of the last name. */
export function getPartyPublicName(party: Pick<PublicParty, "name" | "firstName" | "lastName" | "nickname">): string {
  if (party.nickname) return party.nickname;
  if (party.firstName && party.lastName) return `${party.firstName} ${party.lastName.charAt(0).toUpperCase()}.`;
  return party.name;
}

/** Providers are always named, donors only when they agreed to it, a free text name is public for expenses only. */
export function getPublicCounterparty(row: Pick<FinanceRowLike, "type" | "counterpartyName" | "party">): string | undefined {
  if (row.party) return row.party.kind === "provider" ? row.party.name : row.party.showNamePublicly ? getPartyPublicName(row.party) : undefined;
  return row.type === "expense" ? row.counterpartyName || undefined : undefined;
}

/** Drops internal fields (timestamps, private receipt, tax data) and converts cents to euros. */
export function toPublicFinanceEntry(row: FinanceRowLike): PublicFinanceEntry {
  const counterparty = getPublicCounterparty(row);
  return {
    date: row.date,
    type: row.type,
    category: row.category,
    label: row.label,
    ...(row.description ? { description: row.description } : {}),
    amount: row.amountCents / 100,
    ...(counterparty ? { counterparty } : {}),
    ...(row.paymentMethod === ACCOUNT_BALANCE_METHOD ? { paidFromBalance: true } : {}),
    ...(row.id && row.receiptPublicFileId ? { receiptUrl: `/api/receipts/${row.id}` } : {}),
    ...(row.sourceUrl ? { sourceUrl: row.sourceUrl } : {}),
  };
}

/** Year the piece number is counted in: the document date, or the payment date without one. */
export function pieceYearOf(entry: { date: string; documentDate?: string | null }): number {
  return Number((entry.documentDate || entry.date).slice(0, 4));
}

/** Internal piece number as shown, for example 2026-0007. */
export function formatPieceNumber(year: number | null, seq: number | null): string | null {
  return year === null || seq === null ? null : `${year}-${String(seq).padStart(4, "0")}`;
}

/** Folder of a receipt on the drive: one per provider, one shared by donations and everything else. */
export const OTHER_RECEIPTS_FOLDER = "Donations and other";

export function receiptFolderName(providerName: string | null | undefined): string {
  // Characters kDrive refuses in a name, and a length cap.
  const clean = (providerName ?? "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return clean || OTHER_RECEIPTS_FOLDER;
}

const KDRIVE = "https://kdrive.infomaniak.com/app/share/3832823";

// Latest entries last. Keep the cents exact, the totals are computed from them.
export const FINANCE_ENTRIES: FinanceEntry[] = [
  {
    date: "2026-06-29",
    type: "expense",
    category: "infrastructure",
    label: "Infomaniak Domain Registration",
    description: {
      fr: "Transfert du domaine depuis Cloudflare, nécessaire pour utiliser BunnyCDN.",
      en: "Domain transfer from Cloudflare, needed to use BunnyCDN.",
    },
    amount: 23.52,
  },
  {
    date: "2026-07-01",
    type: "expense",
    category: "infrastructure",
    label: "BunnyCDN",
    description: { fr: "Frais minimum mensuel.", en: "Monthly minimum charge fee." },
    amount: 0.88,
  },
  {
    date: "2026-07-05",
    type: "expense",
    category: "infrastructure",
    label: "Hetzner Server",
    description: { fr: "GCS-EU-SERVER-01", en: "GCS-EU-SERVER-01" },
    amount: 54.84,
  },
  {
    date: "2026-07-27",
    type: "expense",
    category: "infrastructure",
    label: "GreenCloud",
    description: { fr: "GCS-NA-SERVER-01", en: "GCS-NA-SERVER-01" },
    amount: 8.8,
  },
  {
    date: "2026-07-27",
    type: "expense",
    category: "infrastructure",
    label: "Contabo",
    description: { fr: "GCS-EU-SERVER-01", en: "GCS-EU-SERVER-01" },
    amount: 16.8,
  },
  {
    date: "2026-07-29",
    type: "income",
    category: "donation",
    label: "Anonymous donation",
    description: { fr: "Merci infiniment ❤️", en: "Thank you so much ❤️" },
    amount: 20,
  },
  {
    date: "2026-08-11",
    type: "expense",
    category: "infrastructure",
    label: "BunnyCDN",
    description: { fr: "Frais minimum mensuel.", en: "Monthly minimum charge fee." },
    amount: 1.04,
  },
  { date: "2026-08-27", type: "expense", category: "software", label: "Infomaniak kSuite", amount: 7.58 },
  { date: "2026-08-27", type: "expense", category: "software", label: "Domain name (osthelia.org)", amount: 11.04 },
  { date: "2026-08-31", type: "expense", category: "infrastructure", label: "Contabo", amount: 16.8 },
  {
    date: "2026-09-01",
    type: "expense",
    category: "infrastructure",
    label: "BunnyCDN",
    description: { fr: "Frais minimum mensuel.", en: "Monthly minimum charge fee." },
    amount: 1.2,
  },
  { date: "2026-09-27", type: "expense", category: "software", label: "Infomaniak kSuite", amount: 7.58 },
  { date: "2026-09-27", type: "expense", category: "infrastructure", label: "Cloudflare Workers", amount: 4.4 },
  {
    date: "2026-09-30",
    type: "expense",
    category: "software",
    label: "Infomaniak kSuite",
    description: { fr: "Payé d'avance pour octobre et novembre.", en: "Paid in advance for October and November." },
    amount: 7.58,
    sourceUrl: `${KDRIVE}/7ce213fd-b10d-4013-91f8-580ef08841a4`,
  },
  {
    date: "2026-10-02",
    type: "expense",
    category: "infrastructure",
    label: "Public Cloud",
    description: {
      fr: "Le Public Cloud est facturé à l'heure, le premier mois n'est donc pas au prix plein.",
      en: "Public Cloud is paid hourly, so the first month isn't the full price.",
    },
    amount: 3.96,
    sourceUrl: `${KDRIVE}/9d223816-3806-485e-816d-07b462fb13cc`,
  },
  {
    date: "2026-10-27",
    type: "expense",
    category: "infrastructure",
    label: "Cloudflare Workers",
    amount: 23.57,
    sourceUrl: `${KDRIVE}/d64f5818-1d18-48a9-b97e-3350d3f74c55`,
  },
  {
    date: "2026-10-27",
    type: "expense",
    category: "software",
    label: "Infomaniak kSuite",
    description: { fr: "Ajout d'un utilisateur.", en: "Adding one user." },
    amount: 1.84,
    sourceUrl: `${KDRIVE}/071b3c15-14c3-4ba2-8f8e-26ddf8906834`,
  },
  { date: "2026-11-27", type: "expense", category: "infrastructure", label: "Domain Name", amount: 54 },
];

/** Totals of the entries that moved money. Entries paid from a prepaid balance were counted when the balance was topped up. */
export function getFinanceSummary(entries: Pick<PublicFinanceEntry, "type" | "amount" | "paidFromBalance">[]) {
  // Sum in cents to avoid float drift.
  const counted = entries.filter((entry) => !entry.paidFromBalance);
  const cents = (type: FinanceEntry["type"]) => counted.filter((e) => e.type === type).reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  const income = cents("income");
  const expense = cents("expense");
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 };
}
