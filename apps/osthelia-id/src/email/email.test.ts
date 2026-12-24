import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderEmail } from "./layout.ts";
import { fallbackLocale, fill, messages } from "./messages.ts";
import { createSiteEmails, pickLocale } from "./site-emails.ts";

describe("pickLocale", () => {
  const locales = ["en", "de", "zh", "zh-TW"];
  const pick = (localeHeader: string | null, acceptLanguage: string | null) => pickLocale({ localeHeader, acceptLanguage }, locales, "en");

  it.each([
    [null, "en"],
    ["", "en"],
    ["de", "de"],
    ["de-AT", "de"],
    ["zh-TW", "zh-TW"],
    ["zh-tw", "zh-TW"],
    ["zh-HK", "zh"],
    ["fr, de;q=0.8", "de"],
    ["en;q=0.5, de;q=0.9", "de"],
    ["de;q=0, fr", "en"],
    ["*", "en"],
    ["de;q=nonsense", "en"],
  ])("picks Accept-Language %j as %s", (header, locale) => {
    expect(pick(null, header)).toBe(locale);
  });

  it("prefers the locale header over Accept-Language", () => {
    expect(pick("de", "zh")).toBe("de");
    expect(pick("ZH-tw", "de")).toBe("zh-TW");
    expect(pick("zh-HK", "de")).toBe("zh");
  });

  it("ignores a header with a language the site doesn't offer", () => {
    expect(pick("fr", "de")).toBe("de");
    expect(pick("fr", "es")).toBe("en");
    expect(pick("not a locale", null)).toBe("en");
    expect(pick("", "de")).toBe("de");
  });

  it("uses the site's default locale when nothing matches", () => {
    expect(pickLocale({ localeHeader: "fr", acceptLanguage: "es" }, locales, "de")).toBe("de");
  });
});

describe("renderEmail", () => {
  const text = { subject: "Hi <b>", body: "Body & more", cta: 'Go "now"' };

  it("escapes the texts, the site name and the link", () => {
    const { html, text: plain } = renderEmail("A&B", {}, text, 'https://site.test/?a=1&b="x"');

    expect(html).toContain("Hi &lt;b&gt;");
    expect(html).toContain("Body &amp; more");
    expect(html).toContain("Go &quot;now&quot;");
    expect(html).toContain("A&amp;B");
    expect(html).toContain('href="https://site.test/?a=1&amp;b=&quot;x&quot;"');
    expect(plain).toBe('Hi <b>\n\nBody & more\n\nhttps://site.test/?a=1&b="x"');
  });

  it("uses the site's logo and colors", () => {
    const { html } = renderEmail("Site", { logoUrl: "https://site.test/logo.png", accentColor: "#e4ae22", backgroundColor: "#000" }, text, "https://site.test");

    expect(html).toContain('<img src="https://site.test/logo.png" alt="Site"');
    for (const color of ["#e4ae22", "#000"]) expect(html).toContain(color);
  });

  it("always writes the text in black on white", () => {
    const { html } = renderEmail("Site", { textColor: "#fafafa" } as Record<string, string>, text, "https://site.test");

    expect(html).not.toContain("#fafafa");
    expect(html).toContain("background:#ffffff;color:#000000;");
  });

  it("ignores branding values that aren't colors or web URLs", () => {
    const { html } = renderEmail("Site", { logoUrl: "javascript:alert(1)", accentColor: "red;background:url(x)" }, text, "https://site.test");

    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("url(x)");
  });
});

describe("renderEmail language", () => {
  const text = { subject: "s", body: "b", cta: "c" };

  it("sets lang and a left-to-right direction by default", () => {
    expect(renderEmail("Site", {}, text, "https://site.test").html).toContain('<html lang="en" dir="ltr">');
    expect(renderEmail("Site", {}, text, "https://site.test", "zh-TW").html).toContain('<html lang="zh-TW" dir="ltr">');
  });

  it("sets dir=rtl for right-to-left languages", () => {
    expect(renderEmail("Site", {}, text, "https://site.test", "ar").html).toContain('<html lang="ar" dir="rtl">');
  });
});

describe("messages", () => {
  const english = messages[fallbackLocale]!;
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();
  const flatten = (value: object, prefix = ""): Record<string, string> =>
    Object.fromEntries(
      Object.entries(value).flatMap(([key, entry]) =>
        typeof entry === "string" ? [[prefix + key, entry]] : Object.entries(flatten(entry as object, `${prefix}${key}.`)),
      ),
    );

  it("have a file for every language of GC-Stats, and nothing else", () => {
    const files = readdirSync(new URL("./messages", import.meta.url)).map((file) => file.replace(/\.json$/, ""));
    expect(files.sort()).toEqual(Object.keys(messages).sort());
    expect(Object.keys(messages)).toHaveLength(17);
  });

  it("have every email kind, each with a subject, a body and a button text", () => {
    expect(Object.keys(english).sort()).toEqual([
      "changeEmail",
      "confirmEmailChange",
      "emailChanged",
      "existingAccount",
      "invitation",
      "resetPassword",
      "usernameAssigned",
      "usernameChanged",
      "verifyEmail",
    ]);
    expect(Object.keys(flatten(english)).sort()).toEqual([
      "changeEmail.body",
      "changeEmail.cta",
      "changeEmail.subject",
      "confirmEmailChange.body",
      "confirmEmailChange.cta",
      "confirmEmailChange.subject",
      "emailChanged.body",
      "emailChanged.cta",
      "emailChanged.subject",
      "existingAccount.body",
      "existingAccount.cta",
      "existingAccount.subject",
      "invitation.body",
      "invitation.cta",
      "invitation.subject",
      "resetPassword.body",
      "resetPassword.cta",
      "resetPassword.subject",
      "usernameAssigned.body",
      "usernameAssigned.cta",
      "usernameAssigned.subject",
      "usernameChanged.body",
      "usernameChanged.cta",
      "usernameChanged.subject",
      "verifyEmail.body",
      "verifyEmail.cta",
      "verifyEmail.subject",
    ]);
  });

  describe.each(Object.entries(messages).filter(([locale]) => locale !== fallbackLocale))("%s", (locale, texts) => {
    const [flatEnglish, flat] = [flatten(english), flatten(texts)];

    it("has the keys English has, and no others", () => {
      expect(Object.keys(flat).sort()).toEqual(Object.keys(flatEnglish).sort());
    });

    it("uses the same placeholders as English, with every text filled in", () => {
      for (const [key, value] of Object.entries(flat)) {
        expect(value.trim(), `${locale} ${key}`).not.toBe("");
        expect(placeholders(value), `${locale} ${key}`).toEqual(placeholders(flatEnglish[key] ?? ""));
      }
    });
  });

  it("fills the site name in", () => {
    expect(fill("Verify your {site} email", { site: "GC-Stats" })).toBe("Verify your GC-Stats email");
    expect(fill("Hi {other}", { site: "x" })).toBe("Hi {other}");
  });
});

describe("account links of the central site", () => {
  const site = {
    slug: "osthelia",
    host: "osthelia.test",
    name: "Osthelia",
    pageUrls: {},
    emailFrom: "no-reply@osthelia.test",
    emailBranding: {},
    locales: ["en"],
    defaultLocale: "en",
  };

  it("point to the pages of the central host", async () => {
    const sent: string[] = [];
    const sendEmail = async ({ text }: { text: string }) => void sent.push(text);
    const emails = createSiteEmails({ sites: [site as never], centralUrl: new URL("https://auth.osthelia.test"), sendEmail });

    await emails.verifyEmail({ email: "ada@example.test" }, "a");
    await emails.resetPassword({ email: "ada@example.test" }, "b");
    await emails.existingAccount({ email: "ada@example.test" });

    expect(sent[0]).toContain("https://auth.osthelia.test/verify-email?token=a");
    expect(sent[1]).toContain("https://auth.osthelia.test/reset-password?token=b");
    expect(sent[2]).toContain("https://auth.osthelia.test/login");
  });
});
