import { expect, test, addVirtualAuthenticator, logIn, logOut, password, registerAndVerify, totpCode, uniqueEmail } from "./helpers.ts";

test("two-factor authentication: turn it on, sign in with a code and with a backup code, turn it off", async ({ page }) => {
  const email = uniqueEmail("twofactor");
  await registerAndVerify(page, { email });

  const section = page.getByRole("region", { name: "Two-factor authentication" });
  await section.getByLabel("Password for two-factor changes").fill(password);
  await section.getByRole("button", { name: "Enable two-factor authentication" }).click();
  const uri = await section.getByTestId("totp-uri").innerText();
  const backupCode = (await section.getByRole("list", { name: "Backup codes" }).getByRole("listitem").first().innerText()).trim();
  await section.getByLabel("Code from your authenticator").fill(totpCode(uri));
  await section.getByRole("button", { name: "Confirm code" }).click();
  await expect(section.getByText("Two-factor authentication is on")).toBeVisible();

  await logOut(page);
  await logIn(page, email);
  await expect(page.getByRole("heading", { name: "Two-factor authentication" })).toBeVisible();
  // The server accepts a code once, and the set-up used the current one: take the code of the next 30 seconds.
  await page.getByLabel("Code from your authenticator").fill(totpCode(uri, Date.now() + 30_000));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByTestId("signed-in")).toBeVisible();

  await logOut(page);
  await logIn(page, email);
  await page.getByRole("button", { name: "Use a backup code" }).click();
  await page.getByLabel("Backup code").fill(backupCode);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByTestId("signed-in")).toBeVisible();

  const settings = page.getByRole("region", { name: "Two-factor authentication" });
  await settings.getByLabel("Password for two-factor changes").fill(password);
  await settings.getByRole("button", { name: "Generate new backup codes" }).click();
  await expect(settings.getByRole("list", { name: "New backup codes" })).toBeVisible();
  await settings.getByRole("button", { name: "Disable two-factor authentication" }).click();
  await expect(settings.getByText("Two-factor authentication is off")).toBeVisible();
});

test("a wrong two-factor code shows the error code", async ({ page }) => {
  const email = uniqueEmail("badcode");
  await registerAndVerify(page, { email });
  const section = page.getByRole("region", { name: "Two-factor authentication" });
  await section.getByLabel("Password for two-factor changes").fill(password);
  await section.getByRole("button", { name: "Enable two-factor authentication" }).click();
  const uri = await section.getByTestId("totp-uri").innerText();
  await section.getByLabel("Code from your authenticator").fill(totpCode(uri));
  await section.getByRole("button", { name: "Confirm code" }).click();
  await expect(section.getByText("Two-factor authentication is on")).toBeVisible();

  await logOut(page);
  await logIn(page, email);
  await page.getByLabel("Code from your authenticator").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("INVALID_CODE");
});

test("passkeys: add, rename, sign in with it, remove", async ({ page }) => {
  await addVirtualAuthenticator(page);
  const email = uniqueEmail("passkey");
  await registerAndVerify(page, { email });

  const section = page.getByRole("region", { name: "Passkeys" });
  await section.getByLabel("New passkey name").fill("Laptop");
  await section.getByLabel("Password to add a passkey").fill(password);
  await section.getByRole("button", { name: "Add a passkey" }).click();
  const row = section.getByRole("listitem");
  await expect(row.getByLabel("Passkey name")).toHaveValue("Laptop");
  await row.getByLabel("Passkey name").fill("Work laptop");
  await row.getByRole("button", { name: "Rename" }).click();
  await page.reload();
  await expect(section.getByRole("listitem").getByLabel("Passkey name")).toHaveValue("Work laptop");

  await logOut(page);
  await page.goto("/login");
  await page.getByRole("button", { name: "Log in with a passkey" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByTestId("signed-in")).toHaveText(`Signed in as ${email}`);

  await section.getByRole("button", { name: "Remove" }).click();
  await expect(section.getByRole("listitem")).toHaveCount(0);
});

test("the passkey reset notice adds a passkey and closes", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await registerAndVerify(page, { email: uniqueEmail("notice") });
  await page.goto("/passkey-notice");
  await page.getByLabel("Password to add a passkey").fill(password);
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Notice dismissed")).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("region", { name: "Passkeys" }).getByRole("listitem")).toHaveCount(1);
});

test("the passkey reset notice can be dismissed", async ({ page }) => {
  await page.goto("/passkey-notice");
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText("Notice dismissed")).toBeVisible();
});

test("delete the account", async ({ page }) => {
  const email = uniqueEmail("delete");
  await registerAndVerify(page, { email });
  const data = page.getByRole("region", { name: "Your data" });
  await data.getByLabel("Password to confirm").fill(password);
  await data.getByRole("checkbox").check();
  await data.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByTestId("signed-out")).toBeVisible();
  await logIn(page, email);
  await expect(page.locator("p[role=alert]")).toHaveText("INVALID_EMAIL_OR_PASSWORD");
});
