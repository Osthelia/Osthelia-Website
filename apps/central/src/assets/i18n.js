// Texts of the central pages. The HTML holds the English ones, replaced here once the language is known.
const locales = ["en", "fr", "es", "pt", "tr", "ja", "ko", "de", "zh", "it", "pl", "ar", "th", "id", "vi", "fil", "zh-TW"];

/** The website's language cookie, else the browser's languages, else the website's default. */
function detectLocale() {
  const cookie = document.cookie.match(/(?:^|;\s*)NEXT_LOCALE=([\w-]+)/)?.[1];
  for (const tag of [cookie, ...navigator.languages]) {
    if (!tag) continue;
    if (/^zh-(tw|hk|mo|hant)/i.test(tag)) return "zh-TW";
    const base = tag.split("-")[0].toLowerCase();
    const locale = base === "tl" ? "fil" : base;
    if (locales.includes(locale)) return locale;
  }
  return "fr";
}

const locale = detectLocale();
const { default: messages } = await import(`./messages/${locale}.js`);

export const t = (key) => messages[key];

document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
for (const element of document.querySelectorAll("[data-i18n]")) element.textContent = t(element.dataset.i18n);
for (const element of document.querySelectorAll("[data-i18n-label]")) element.setAttribute("aria-label", t(element.dataset.i18nLabel));
