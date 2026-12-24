import { centralSiteSlug, LOCALE_HEADER } from "@osthelia/id-contract";
import type { Site } from "../auth/auth.ts";
import { requestHost } from "../host.ts";
import { renderEmail } from "./layout.ts";
import { type EmailKind, fallbackLocale, fill, messages } from "./messages.ts";
import type { SendEmail } from "./send.ts";

interface Recipient {
  email: string;
}

/** The site locale for one language tag (`de`, `de-AT`, `zh-tw`): an exact match, or else the tag's base language. */
function matchLocale(tag: string, byTag: Map<string, string>) {
  const lower = tag.trim().toLowerCase();
  return byTag.get(lower) ?? byTag.get(lower.split("-")[0]!);
}

/**
 * The language of an email, in this order: the locale header of the `@osthelia/auth` client, `Accept-Language`,
 * the site's default locale. Only the site's own `locales` can win.
 */
export function pickLocale(request: { localeHeader?: string | null; acceptLanguage?: string | null }, locales: string[], defaultLocale: string) {
  const byTag = new Map(locales.map((locale) => [locale.toLowerCase(), locale]));
  const fromHeader = request.localeHeader ? matchLocale(request.localeHeader, byTag) : undefined;
  if (fromHeader) return fromHeader;

  const wanted = (request.acceptLanguage ?? "")
    .split(",")
    .map((entry, index) => {
      const [tag = "", ...params] = entry.split(";").map((part) => part.trim());
      const q = params.find((param) => param.startsWith("q="));
      return { tag, weight: q ? Number(q.slice(2)) : 1, index };
    })
    .filter(({ tag, weight }) => tag && tag !== "*" && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);

  for (const { tag } of wanted) {
    const locale = matchLocale(tag, byTag);
    if (locale) return locale;
  }
  return defaultLocale;
}

/** The texts in the chosen language, or in English when there are none for it, and the language they are in. */
function textFor(kind: EmailKind, locale: string, siteName: string, extra: Record<string, string> = {}) {
  const language = [locale, locale.split("-")[0]!].find((candidate) => candidate in messages) ?? fallbackLocale;
  const text = messages[language]![kind];
  const values = { site: siteName, ...extra };
  return { language, text: { subject: fill(text.subject, values), body: fill(text.body, values), cta: fill(text.cta, values) } };
}

// The pages the central host has itself, for the ones its site does not list.
const centralPages: Record<string, string> = {
  login: "/login",
  verifyEmail: "/verify-email",
  resetPassword: "/reset-password",
  organizationInvitation: "/organization-invitation",
};

/** A page of the site from `site.pageUrls`, with `{locale}` filled in and the token as a query parameter. */
function pageLink(site: Site, centralUrl: URL, page: string, locale: string, token?: string) {
  const path = site.slug === centralSiteSlug ? centralPages[page] : undefined;
  const template = site.pageUrls[page] ?? (path && new URL(path, centralUrl).href);
  if (!template) throw new Error(`Site ${site.slug} has no ${page} page URL`);
  const url = new URL(template.replaceAll("{locale}", encodeURIComponent(locale)));
  if (token) url.searchParams.set("token", token);
  return url.href;
}

/** Account emails with the sender, branding, links and language of the site the request came in on. */
export function createSiteEmails({ sites, centralUrl, sendEmail }: { sites: Site[]; centralUrl: URL; sendEmail: SendEmail }) {
  const centralHost = centralUrl.host;
  const byHost = new Map(sites.map((site) => [site.host, site]));
  const centralSite = sites.find((site) => site.slug === centralSiteSlug);
  if (centralSite) byHost.set(centralHost, centralSite);

  async function send(kind: EmailKind, page: string, to: Recipient, request: Request | undefined, token?: string, values?: Record<string, string>) {
    // Server-side calls without a request act for the central host.
    const host = request ? requestHost(request) : centralHost;
    const site = byHost.get(host);
    if (!site) throw new Error(`No site to send emails for ${host}`);

    const locale = pickLocale(
      { localeHeader: request?.headers.get(LOCALE_HEADER), acceptLanguage: request?.headers.get("accept-language") },
      site.locales,
      site.defaultLocale,
    );
    const link = pageLink(site, centralUrl, page, locale, token);
    const { language, text } = textFor(kind, locale, site.name, values);
    const email = renderEmail(site.name, site.emailBranding, text, link, language);
    await sendEmail({ from: `${site.name} <${site.emailFrom}>`, to: to.email, ...email });
  }

  return {
    verifyEmail: (to: Recipient, token: string, request?: Request) => send("verifyEmail", "verifyEmail", to, request, token),
    resetPassword: (to: Recipient, token: string, request?: Request) => send("resetPassword", "resetPassword", to, request, token),
    /** The link carries the invitation's ID as `token`. */
    invitation: (to: Recipient, invitationId: string, organizationName: string, request?: Request) =>
      send("invitation", "organizationInvitation", to, request, invitationId, { organization: organizationName }),
    /** Sent instead of a confirmation when someone registers with an email that already has an account. */
    existingAccount: (to: Recipient, request?: Request) => send("existingAccount", "login", to, request),
    /** The confirmation link for a new address, sent to that address. It opens the site's verification page. */
    changeEmail: (to: Recipient, token: string, request?: Request) => send("changeEmail", "verifyEmail", to, request, token),
    /** Asks the current address to approve a change before the new address gets its link. */
    confirmEmailChange: (to: Recipient, newEmail: string, token: string, request?: Request) =>
      send("confirmEmailChange", "verifyEmail", to, request, token, { newEmail }),
    /** Tells the old address that the account's address was changed. */
    emailChanged: (to: Recipient, request?: Request) => send("emailChanged", "login", to, request),
    /** Tells an imported account that its username had to change. */
    usernameChanged: (to: Recipient, previousUsername: string, username: string, request?: Request) =>
      send("usernameChanged", "login", to, request, undefined, { previousUsername, username }),
    /** Tells an imported account that had no username which one it got. */
    usernameAssigned: (to: Recipient, username: string, request?: Request) => send("usernameAssigned", "login", to, request, undefined, { username }),
  };
}
