export const SITE_NAME = "Osthelia";

/** Public origin of the site, without trailing slash. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://osthelia.org").replace(/\/$/, "");

/** One address per place that shows or uses it, so each can change on its own. */
export const EMAILS = {
  contactSection: "contact@osthelia.org",
  recruitmentBand: "board@osthelia.org",
  applicationError: "board@osthelia.org",
  legalEditor: "board@osthelia.org",
  legalThirdParty: "board@osthelia.org",
  legalContact: "board@osthelia.org",
  privacyRights: "gpdr@osthelia.org",
  aiQuestions: "contact@osthelia.org",
  /** Receives the contact form. */
  contactInbox: "contact@osthelia.org",
  /** Receives the applications. */
  applicationInbox: "board@osthelia.org",
  /** Sender of the form mails when RESEND_FROM is unset. */
  sender: "contact@osthelia.org",
} as const;

/** Last edit of each text page (ISO date), shown as "last updated". Bump a page's date when its content changes. */
export const LEGAL_UPDATED_AT = {
  legalNotice: "2026-12-04",
  privacy: "2026-12-08",
  aiUsage: "2026-12-08",
} as const;

/** Asso Connect page, overridable with NEXT_PUBLIC_ASSO_CONNECT_URL. */
export const PAYPAL_URL = process.env.NEXT_PUBLIC_PAYPAL_URL || "https://www.paypal.com/donate/?hosted_button_id=AGZ5M6NWP72RS";

export const SOCIALS = {
  discord: "https://discord.gg/kFHNN8cDXJ",
  x: "https://x.com/Osthelia",
  github: "https://github.com/Osthelia",
  bluesky: process.env.NEXT_PUBLIC_BLUESKY_URL || null,
} as const;

/** HelloAsso donation page. Unset = the option shows as "coming soon" in the support dialog. */
export const HELLOASSO_URL = process.env.NEXT_PUBLIC_HELLOASSO_URL || "https://www.helloasso.com/associations/osthelia/formulaires/1";

/** Year the association was created. */
export const FOUNDED_YEAR = 2026;

/** Number of association members shown on the home page. */
export const MEMBERS_COUNT = 0;
