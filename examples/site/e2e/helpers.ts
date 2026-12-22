import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, expect, type Page, test as base } from "@playwright/test";
import axe from "axe-core";

/**
 * In production the ingress sends every request on with the client's address in `X-Forwarded-For`, and Osthelia ID
 * refuses requests that arrive through a site without one. The tests play the ingress, with a different address
 * for each test so that the per-address rate limits of one test never affect another.
 */
const clientAddress = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
const withClientAddress = () => ({ "x-forwarded-for": clientAddress() });

export const test = base.extend({
  // Playwright reads the fixtures a function needs from its first parameter, so it has to be a destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => use(withClientAddress()),
});
export { expect };

/** A second browser, for a second person or device. */
export const newBrowserContext = (browser: Browser) => browser.newContext({ extraHTTPHeaders: withClientAddress() });

export const password = "correct horse battery staple";

/** An address nobody else in the run uses, so the tests never depend on each other's accounts. */
export const uniqueEmail = (label: string) => `${label}-${randomBytes(4).toString("hex")}@example.test`;

const serverLog = process.env.E2E_SERVER_LOG ?? join(import.meta.dirname, "../.e2e/server.log");

interface Email {
  to: string;
  subject: string;
  text: string;
  /** The first link in the text. */
  link: string;
}

async function readEmails(): Promise<Email[]> {
  const log = await readFile(serverLog, "utf8").catch(() => "");
  // The console sender prints `Email from <from> to <to>: <subject>` and then the plain text of the email.
  return log
    .split(/^Email from /m)
    .slice(1)
    .map((entry) => {
      const [header = "", ...rest] = entry.split("\n");
      const match = /^.* to (\S+): (.*)$/.exec(header);
      const text = rest.join("\n");
      return { to: match?.[1] ?? "", subject: match?.[2] ?? "", text, link: /https?:\/\/\S+/.exec(text)?.[0] ?? "" };
    });
}

/** How many emails to an address, with a subject that contains `subject`, the server has printed so far. */
export async function countEmails(to: string, subject: string) {
  return (await readEmails()).filter((email) => email.to === to && email.subject.includes(subject)).length;
}

/** Waits for the newest email to an address that the server printed, optionally with a subject that contains `subject`. */
export async function waitForEmail(to: string, subject?: string): Promise<Email> {
  let found: Email | undefined;
  await expect
    .poll(
      async () => {
        found = (await readEmails()).findLast((email) => email.to === to && (!subject || email.subject.includes(subject)));
        return found !== undefined;
      },
      { message: `an email to ${to}`, timeout: 15_000 },
    )
    .toBe(true);
  return found!;
}

/** Registers an account and confirms its address through the emailed link, which signs the user in on the settings page. */
export async function registerAndVerify(
  page: Page,
  { email, name = "Test User", username = email.split("@")[0]! }: { email: string; name?: string; username?: string },
) {
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const { link } = await waitForEmail(email, "Verify");
  await page.goto(link);
  await expect(page.getByTestId("signed-in")).toHaveText(`Signed in as ${email}`);
}

export async function logIn(page: Page, email: string, secret = password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}

export async function logOut(page: Page) {
  await page.goto("/logout");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "You are logged out" })).toBeVisible();
}

/** The current authenticator code for a `otpauth://` URI (RFC 6238 with the SHA-1, 6 digit, 30 second defaults Better Auth uses). */
export function totpCode(uri: string, at = Date.now()) {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.toUpperCase().replace(/=+$/, "")].map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)?.map((byte) => parseInt(byte, 2)) ?? []);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, "0");
}

/** Gives the page a virtual authenticator, so passkeys can be created and used without a person touching a key. */
export async function addVirtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return cdp;
}

/** Runs axe on the page as it is now and fails with the violations. */
export async function expectAccessible(page: Page) {
  await page.addScriptTag({ content: axe.source });
  const results = await page.evaluate(() => (globalThis as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run());
  expect(results.violations).toEqual([]);
}
