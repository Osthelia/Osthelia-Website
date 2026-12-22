/** The links to the Osthelia site's terms and privacy policy, shown on every page. */
export interface LegalLinks {
  terms: string;
  privacy: string;
}

/** Both URLs or neither, like the credentials of a social login. Throws on one alone or on anything but an http(s) URL. */
export function parseLegalLinks(terms: string | undefined, privacy: string | undefined): LegalLinks | undefined {
  if (!terms && !privacy) return undefined;
  if (!terms || !privacy) throw new Error("OSTHELIA_TERMS_URL and OSTHELIA_PRIVACY_URL must be set together");
  const checks: [string, string][] = [
    ["OSTHELIA_TERMS_URL", terms],
    ["OSTHELIA_PRIVACY_URL", privacy],
  ];
  for (const [name, value] of checks) {
    if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) throw new Error(`${name} must be an http(s) URL`);
  }
  return { terms, privacy };
}
