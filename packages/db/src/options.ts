// Single source of truth for the enum values, shared by the database schema, the validators and the forms.
export const FINANCE_TYPES = ["income", "expense"] as const;
export const FINANCE_CATEGORIES = ["infrastructure", "software", "donation"] as const;

export type FinanceTypeValue = (typeof FINANCE_TYPES)[number];
export type FinanceCategoryValue = (typeof FINANCE_CATEGORIES)[number];
