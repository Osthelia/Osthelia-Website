export const SITE_NAME = "Osthelia";

/** Public origin of the site, without trailing slash. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://osthelia.org").replace(/\/$/, "");

export const CONTACT_EMAIL = "contact@osthelia.org";

/** Address for data protection (GDPR) requests. */
export const BOARD_EMAIL = "board@osthelia.org";

/** Last edit of the legal pages (ISO date), shown as "last updated". Bump it when their content changes. */
export const LEGAL_UPDATED_AT = "2026-12-04";

/** Asso Connect page, overridable with NEXT_PUBLIC_ASSO_CONNECT_URL. */
export const ASSO_CONNECT_URL =
  process.env.NEXT_PUBLIC_ASSO_CONNECT_URL || "https://osthelia.assoconnect.com/collect/donation/01M95JN1EXC7FYGQ9RFTTTDW5K/osthelia";

export const SOCIALS = {
  discord: "https://discord.gg/kFHNN8cDXJ",
  x: "https://x.com/Osthelia",
  github: "https://github.com/Osthelia",
  bluesky: process.env.NEXT_PUBLIC_BLUESKY_URL || null,
} as const;

/** HelloAsso donation page. Unset = the option shows as "coming soon" in the support dialog. */
export const HELLOASSO_URL = process.env.NEXT_PUBLIC_HELLOASSO_URL || "https://www.helloasso.com/associations/osthelia/formulaires/1";

/** Number of association members shown on the home page. */
export const MEMBERS_COUNT = 0;
