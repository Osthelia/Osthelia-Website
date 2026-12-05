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
export type PublicFinanceEntry = Omit<FinanceEntry, "description"> & { description?: string };

/** Database row shape needed to build a public entry. */
type FinanceRowLike = {
  date: string;
  type: FinanceEntry["type"];
  category: FinanceCategory;
  label: string;
  description: string | null;
  amountCents: number;
  sourceUrl: string | null;
};

/** Drops internal fields (id, timestamps) and converts cents to euros. */
export function toPublicFinanceEntry(row: FinanceRowLike): PublicFinanceEntry {
  return {
    date: row.date,
    type: row.type,
    category: row.category,
    label: row.label,
    ...(row.description ? { description: row.description } : {}),
    amount: row.amountCents / 100,
    ...(row.sourceUrl ? { sourceUrl: row.sourceUrl } : {}),
  };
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

export function getFinanceSummary(entries: Pick<FinanceEntry, "type" | "amount">[]) {
  // Sum in cents to avoid float drift.
  const cents = (type: FinanceEntry["type"]) => entries.filter((e) => e.type === type).reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  const income = cents("income");
  const expense = cents("expense");
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 };
}
