import ar from "./messages/ar.json" with { type: "json" };
import de from "./messages/de.json" with { type: "json" };
import en from "./messages/en.json" with { type: "json" };
import es from "./messages/es.json" with { type: "json" };
import fil from "./messages/fil.json" with { type: "json" };
import fr from "./messages/fr.json" with { type: "json" };
import id from "./messages/id.json" with { type: "json" };
import it from "./messages/it.json" with { type: "json" };
import ja from "./messages/ja.json" with { type: "json" };
import ko from "./messages/ko.json" with { type: "json" };
import pl from "./messages/pl.json" with { type: "json" };
import pt from "./messages/pt.json" with { type: "json" };
import th from "./messages/th.json" with { type: "json" };
import tr from "./messages/tr.json" with { type: "json" };
import vi from "./messages/vi.json" with { type: "json" };
import zhTW from "./messages/zh-TW.json" with { type: "json" };
import zh from "./messages/zh.json" with { type: "json" };

// Email texts: one file per language in `messages/`, the same languages as GC-Stats.
// Texts use next-intl's ICU message syntax, so they can be copied between the two without changes.
// Placeholders: `{site}`, the site's name; invitations also use `{organization}`,
// username changes `{previousUsername}` and `{username}`, email change approvals `{newEmail}`.

export interface EmailText {
  subject: string;
  body: string;
  cta: string;
}

export type EmailKind =
  | "verifyEmail"
  | "resetPassword"
  | "existingAccount"
  | "invitation"
  | "changeEmail"
  | "confirmEmailChange"
  | "emailChanged"
  | "usernameChanged"
  | "usernameAssigned";

export type EmailMessages = Record<EmailKind, EmailText>;

export const fallbackLocale = "en";

/** Languages written right to left. Same as `rtlLocales` in GC-Stats. */
export const rtlLocales = ["ar"];

export const messages: Record<string, EmailMessages> = { ar, de, en, es, fil, fr, id, it, ja, ko, pl, pt, th, tr, vi, "zh-TW": zhTW, zh };

/** Fills the `{name}` placeholders of a text. */
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
