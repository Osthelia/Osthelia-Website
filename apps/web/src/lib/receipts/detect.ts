import { FOREIGN_CURRENCIES, type PaymentMethodValue } from "@osthelia/db/options";

/** A box as fractions (0 to 1) of the width and height of the whole document. */
export type Rect = { x: number; y: number; w: number; h: number };

/** A piece of text from the PDF text layer, with its place on the document. */
export type TextItem = { text: string; page: number; rect: Rect };

/** Form fields that can be read from a receipt. */
export type DetectableField = "documentNumber" | "documentDate" | "amount" | "vat" | "originalCurrency" | "originalAmount" | "partyId" | "paymentMethod";

export type Detection = { field: DetectableField; value: string; rects: Rect[] };

export type KnownParty = { id: string; name: string };

type Span = { start: number; end: number; rect: Rect };
type Line = { text: string; spans: Span[] };

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** Groups the text pieces into reading lines: same page, same height, left to right. */
export function buildLines(items: TextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const groups: TextItem[][] = [];
  for (const item of sorted) {
    const group = groups.at(-1);
    const first = group?.[0];
    const sameLine =
      group &&
      first &&
      first.page === item.page &&
      Math.abs(first.rect.y + first.rect.h / 2 - (item.rect.y + item.rect.h / 2)) < Math.max(first.rect.h, item.rect.h) * 0.6;
    if (sameLine) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    const ordered = [...group].sort((a, b) => a.rect.x - b.rect.x);
    let text = "";
    const spans: Span[] = [];
    for (const item of ordered) {
      if (text) text += " ";
      spans.push({ start: text.length, end: text.length + item.text.length, rect: item.rect });
      text += item.text;
    }
    return { text, spans };
  });
}

/** Box around the pieces of a line that overlap the character range. */
function rectOf(line: Line, start: number, end: number): Rect {
  const hit = line.spans.filter((span) => span.start < end && span.end > start).map((span) => span.rect);
  return union(hit.length > 0 ? hit : line.spans.map((span) => span.rect));
}

// Dates

const MONTHS: Record<string, number> = {
  jan: 1,
  janv: 1,
  janvier: 1,
  january: 1,
  feb: 2,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  february: 2,
  mar: 3,
  mars: 3,
  march: 3,
  apr: 4,
  avr: 4,
  avril: 4,
  april: 4,
  may: 5,
  mai: 5,
  jun: 6,
  juin: 6,
  june: 6,
  jul: 7,
  juil: 7,
  juillet: 7,
  july: 7,
  aug: 8,
  aout: 8,
  august: 8,
  sep: 9,
  sept: 9,
  septembre: 9,
  september: 9,
  oct: 10,
  octobre: 10,
  october: 10,
  nov: 11,
  novembre: 11,
  november: 11,
  dec: 12,
  decembre: 12,
  december: 12,
};

const group = (match: RegExpMatchArray, index: number) => match[index] ?? "";
const num = (match: RegExpMatchArray, index: number) => Number(group(match, index));

function toIso(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : null;
}

type FoundDate = { iso: string; start: number; end: number };

/** Every date written in the text, in numeric (day first unless impossible) or named form, as YYYY-MM-DD. */
export function findDates(text: string): FoundDate[] {
  const found: FoundDate[] = [];
  const add = (match: RegExpMatchArray, iso: string | null) => {
    if (iso && match.index !== undefined) found.push({ iso, start: match.index, end: match.index + match[0].length });
  };
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m, toIso(num(m, 1), num(m, 2), num(m, 3)));
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    const [a, b] = [num(m, 1), num(m, 2)];
    // Day first, except when the second number cannot be a month.
    add(m, b > 12 && a <= 12 ? toIso(num(m, 3), a, b) : toIso(num(m, 3), b, a));
  }
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th|er)?\s+([A-Za-zÀ-ÿ]{3,9})\.?,?\s+(\d{4})\b/g))
    add(m, toIso(num(m, 3), MONTHS[normalize(group(m, 2))] ?? 0, num(m, 1)));
  for (const m of text.matchAll(/\b([A-Za-zÀ-ÿ]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g))
    add(m, toIso(num(m, 3), MONTHS[normalize(group(m, 1))] ?? 0, num(m, 2)));
  return found.sort((a, b) => a.start - b.start);
}

// Amounts

const MONEY = /(?<![\d.,])(\d{1,3}(?:[\s.,']\d{3})+|\d+)[.,](\d{2})(?!\d)(?!\s*%)/g;

type FoundMoney = { cents: number; start: number; end: number };

/** Amounts with two decimals, thousands separators and a percentage excluded. */
export function findMoney(text: string): FoundMoney[] {
  return [...text.matchAll(MONEY)].map((m) => ({
    cents: Number(group(m, 1).replace(/\D/g, "")) * 100 + num(m, 2),
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  }));
}

const centsToText = (cents: number) => (cents / 100).toFixed(2);

const SUBTOTAL = /(sub ?total|sous[- ]?total|\bht\b|excl|hors taxe|before tax|total (tva|vat|tax))/i;
const TOTAL_STRONG =
  /(amount due|total due|balance due|amount paid|grand total|net (à|a) payer|total (ttc|incl|à payer|a payer|paid|charged)|montant (ttc|total|à payer|a payer)|\bttc\b)/i;
const TOTAL_WEAK = /\b(total|amount)\b/i;

/** Currency written on a line: euro, one of the known foreign currencies, or null when none is written. */
function currencyOf(text: string): string | null {
  if (/€|\bEUR\b/.test(text)) return "EUR";
  if (/£/.test(text)) return "GBP";
  if (/\$/.test(text) && !/\b(CAD|AUD)\b/.test(text)) return "USD";
  return FOREIGN_CURRENCIES.find((code) => new RegExp(`\\b${code}\\b`).test(text)) ?? null;
}

// Number

const NUMBER_LABEL = /\b(invoice|facture|receipt|re[cç]u|bill)\b(?:\s*(?:number|num[eé]ro|num|no|n[°ºo]))?\s*[:#.]?\s*/gi;
const TOKEN = /^([A-Z0-9][A-Z0-9\-/._]{2,})/i;

function numberTokenAfter(text: string, from: number): string | null {
  const token = TOKEN.exec(text.slice(from))?.[1]?.replace(/[._-]+$/, "");
  if (!token || !/\d/.test(token) || token.length < 3) return null;
  return findDates(token).length > 0 ? null : token;
}

// Matching

function detectNumber(lines: Line[]): Detection | null {
  for (const [index, line] of lines.entries()) {
    for (const match of line.text.matchAll(NUMBER_LABEL)) {
      const from = (match.index ?? 0) + match[0].length;
      const token = numberTokenAfter(line.text, from);
      if (token) return { field: "documentNumber", value: token, rects: [rectOf(line, match.index ?? 0, from + token.length)] };
    }
    // The label alone on its line, the number below it.
    if (/\b(invoice|facture)\s*(number|num[eé]ro|no|n[°º])\s*:?\s*$/i.test(line.text)) {
      const next = lines[index + 1];
      const token = next ? numberTokenAfter(next.text, 0) : null;
      if (next && token) return { field: "documentNumber", value: token, rects: [rectOf(next, 0, token.length)] };
    }
  }
  // A bare title ("Invoice") with the number at the end of one of the next lines, after the issuer.
  for (const [index, line] of lines.entries()) {
    if (!/^(invoice|facture)$/i.test(line.text.trim())) continue;
    for (const next of lines.slice(index + 1, index + 4)) {
      const match = /\b(\d{5,})\s*$/.exec(next.text);
      if (match) return { field: "documentNumber", value: group(match, 1), rects: [rectOf(next, match.index, match.index + match[0].trimEnd().length)] };
    }
  }
  return null;
}

function detectDate(lines: Line[]): Detection | null {
  let best: { score: number; iso: string; rect: Rect } | null = null;
  lines.forEach((line, index) => {
    if (/(due|[eé]ch[eé]ance|expir|valid)/i.test(line.text)) return;
    const strong = /(invoice|facture|issue|[eé]mission|billing|facturation)/i.test(line.text);
    if (!strong && !/\bdate\b/i.test(line.text)) return;
    let date = findDates(line.text)[0];
    let target = line;
    // The label alone on its line, the date below it.
    const below = lines[index + 1];
    if (!date && below) {
      date = findDates(below.text)[0];
      target = below;
    }
    if (!date) return;
    const score = strong ? 2 : 1;
    if (!best || score > best.score) best = { score, iso: date.iso, rect: rectOf(target, date.start, date.end) };
  });
  const found = best as { iso: string; rect: Rect } | null;
  return found ? { field: "documentDate", value: found.iso, rects: [found.rect] } : null;
}

function detectAmounts(lines: Line[]): Detection[] {
  const candidates: { tier: number; cents: number; currency: string | null; rect: Rect }[] = [];
  lines.forEach((line, index) => {
    if (SUBTOTAL.test(line.text)) return;
    const tier = TOTAL_STRONG.test(line.text) ? 2 : TOTAL_WEAK.test(line.text) ? 1 : 0;
    if (tier === 0) return;
    let source = line;
    let money = findMoney(line.text).at(-1);
    // The label alone on its line, the amount below it.
    const below = lines[index + 1];
    if (!money && below) {
      source = below;
      money = findMoney(below.text).at(-1);
    }
    if (!money) return;
    candidates.push({ tier, cents: money.cents, currency: currencyOf(source.text) ?? currencyOf(line.text), rect: rectOf(source, money.start, money.end) });
  });
  if (candidates.length === 0) return [];

  const top = Math.max(...candidates.map((candidate) => candidate.tier));
  const best = candidates.filter((candidate) => candidate.tier === top).sort((a, b) => b.cents - a.cents)[0];
  if (!best) return [];
  const currency = best.currency ?? lines.map((line) => currencyOf(line.text)).find(Boolean) ?? "EUR";

  // Euros fill the amount. Another currency only fills the original amount, the euro charge is not on the document.
  if (currency !== "EUR") {
    return [
      { field: "originalCurrency", value: currency, rects: [best.rect] },
      { field: "originalAmount", value: centsToText(best.cents), rects: [best.rect] },
    ];
  }
  const found: Detection[] = [{ field: "amount", value: centsToText(best.cents), rects: [best.rect] }];

  // The VAT line itself: not a total, not a price before tax, and the one with a rate when several mention VAT.
  const vatLines = lines.filter(
    (line) =>
      /\b(tva|vat|sales tax|tax)\b/i.test(line.text) &&
      !TOTAL_STRONG.test(line.text) &&
      !/(excl|hors|\bex\b|\bht\b|no tax|before|price|prix)/i.test(line.text) &&
      findMoney(line.text).length > 0,
  );
  const vatLine = vatLines.find((line) => line.text.includes("%")) ?? vatLines[0];
  const vat = vatLine ? findMoney(vatLine.text).at(-1) : undefined;
  if (vatLine && vat && vat.cents < best.cents) found.push({ field: "vat", value: centsToText(vat.cents), rects: [rectOf(vatLine, vat.start, vat.end)] });
  return found;
}

const PAYMENT_PATTERNS: [PaymentMethodValue, RegExp][] = [
  ["paypal", /paypal/i],
  ["card", /\b(visa|mastercard|master card|amex|american express|carte (bancaire|bleue)|credit card|debit card|card ending)\b/i],
  ["direct_debit", /(sepa direct debit|direct debit|pr[eé]l[eè]vement)/i],
  ["transfer", /(virement|bank transfer|wire transfer)/i],
];

function detectPayment(lines: Line[]): Detection | null {
  for (const [method, pattern] of PAYMENT_PATTERNS) {
    for (const line of lines) {
      const match = pattern.exec(line.text);
      if (match) return { field: "paymentMethod", value: method, rects: [rectOf(line, match.index, match.index + match[0].length)] };
    }
  }
  return null;
}

/** The known provider or donor whose name is written on the document, the longest name first. */
function detectParty(items: TextItem[], parties: KnownParty[]): Detection | null {
  const byLength = [...parties].filter((party) => party.name.trim().length >= 3).sort((a, b) => b.name.length - a.name.length);
  for (const party of byLength) {
    const name = normalize(party.name.trim());
    const item = items.find((candidate) => normalize(candidate.text).includes(name));
    if (item) return { field: "partyId", value: party.id, rects: [item.rect] };
  }
  return null;
}

/** Reads the fields of a receipt from its text layer. Pure heuristics, nothing leaves the browser. */
export function detectFields(items: TextItem[], parties: KnownParty[]): Detection[] {
  if (items.length === 0) return [];
  const lines = buildLines(items);
  return [detectNumber(lines), detectDate(lines), ...detectAmounts(lines), detectPayment(lines), detectParty(items, parties)].filter(
    (found): found is Detection => found !== null,
  );
}
