/** Request header the `@osthelia/auth` client sets to the language the user is using on the site, for example `de` or `zh-TW`. */
export const LOCALE_HEADER = "x-osthelia-locale";

/** Name of the session cookie Osthelia ID sets on each site's own origin. */
export const SESSION_COOKIE = "__Host-osthelia.session_token";

/** How recently an admin must have signed in to change anything. */
export const ADMIN_FRESH_AGE_MS = 60 * 60 * 1000;
