import { type EmailText, fallbackLocale, rtlLocales } from "./messages.ts";

/** The keys of `site.emailBranding` the layout reads. Missing or malformed values fall back to the defaults. */
export interface EmailBranding {
  logoUrl?: string;
  accentColor?: string;
  backgroundColor?: string;
  textColor?: string;
}

const defaults = { accentColor: "#9b5cff", backgroundColor: "#f4f4f5", textColor: "#18181b" };

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const color = (value: string | undefined, fallback: string) => (value && /^#(?:[0-9a-f]{3}){1,2}$/i.test(value) ? value : fallback);

function httpUrl(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Title, one paragraph and a button: every account email has this shape. `language` sets `lang` and, for right-to-left languages, `dir`. */
export function renderEmail(siteName: string, branding: EmailBranding, { subject, body, cta }: EmailText, link: string, language = fallbackLocale) {
  const dir = rtlLocales.includes(language.split("-")[0]!) ? "rtl" : "ltr";
  const accent = color(branding.accentColor, defaults.accentColor);
  const background = color(branding.backgroundColor, defaults.backgroundColor);
  const textColor = color(branding.textColor, defaults.textColor);
  const logoUrl = httpUrl(branding.logoUrl);
  const header = logoUrl
    ? `<img src="${escape(logoUrl)}" alt="${escape(siteName)}" height="32" style="display:block;height:32px;margin-bottom:20px;">`
    : `<div style="font-size:14px;font-weight:700;color:${accent};margin-bottom:20px;">${escape(siteName)}</div>`;

  const html = `<!doctype html>
<html lang="${escape(language)}" dir="${dir}">
  <body style="margin:0;padding:32px 16px;background:${background};font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" style="max-width:480px;margin:0 auto;">
      <tr>
        <td style="padding:28px;color:${textColor};">
          ${header}
          <h1 style="margin:0 0 12px;font-size:18px;">${escape(subject)}</h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.6;">${escape(body)}</p>
          <a href="${escape(link)}" style="display:inline-block;padding:11px 20px;border-radius:8px;background:${accent};color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">${escape(cta)}</a>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text: `${subject}\n\n${body}\n\n${link}` };
}
