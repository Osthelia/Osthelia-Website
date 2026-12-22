import { expect, test, addVirtualAuthenticator, expectAccessible, logIn, password, registerAndVerify, totpCode, uniqueEmail, waitForEmail } from "./helpers.ts";

// Every building block, in each of its states.

test.describe("signed out", () => {
  test("login, with the passkey and social buttons", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Continue with discord" })).toBeVisible();
    await expectAccessible(page);
  });

  test("login: wrong password error", async ({ page }) => {
    await logIn(page, uniqueEmail("a11y"), "wrong");
    await expect(page.locator("p[role=alert]")).toBeVisible();
    await expectAccessible(page);
  });

  test("register", async ({ page }) => {
    await page.goto("/register");
    await expectAccessible(page);
  });

  test("register: done", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Name", { exact: true }).fill("Access");
    await page.getByLabel("Username").fill(`user${Date.now()}`);
    await page.getByLabel("Email").fill(uniqueEmail("a11y-done"));
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Register" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expectAccessible(page);
  });

  test("password reset: request, sent and new password", async ({ page }) => {
    const email = uniqueEmail("a11y-reset");
    await registerAndVerify(page, { email });
    await page.goto("/logout");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByRole("heading", { name: "You are logged out" })).toBeVisible();

    await page.goto("/reset-password");
    await expectAccessible(page);
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send the link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expectAccessible(page);

    await page.goto((await waitForEmail(email, "Reset your")).link);
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await expectAccessible(page);
    await page.getByLabel("New password").fill("a brand new passphrase");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
    await expectAccessible(page);
  });

  test("email confirmation: resend", async ({ page }) => {
    await page.goto("/verify-email");
    await expectAccessible(page);
    await page.getByLabel("Email").fill(uniqueEmail("a11y-verify"));
    await page.getByRole("button", { name: "Send the link again" }).click();
    await expect(page.getByText(/We sent the link again/)).toBeVisible();
    await expectAccessible(page);
  });

  test("logout confirmation: nobody signed in", async ({ page }) => {
    await page.goto("/logout");
    await expect(page.getByText("You are not logged in.")).toBeVisible();
    await expectAccessible(page);
  });

  test("passkey reset notice", async ({ page }) => {
    await page.goto("/passkey-notice");
    await expect(page.getByRole("heading", { name: "Your passkeys were reset" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Not now" }).click();
    await expectAccessible(page);
  });

  test("organization: create form and invitation page", async ({ page }) => {
    await page.goto("/organization");
    await expectAccessible(page);
    await page.goto("/organization-invitation?token=none");
    await expectAccessible(page);
  });
});

test.describe("signed in", () => {
  test("settings, every section", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await registerAndVerify(page, { email: uniqueEmail("a11y-settings") });
    await expect(page.getByRole("region", { name: "Sessions" }).getByRole("listitem")).toHaveCount(1);
    await expectAccessible(page);

    // The states that add elements: the 2FA set-up, a passkey and the data export.
    const twoFactor = page.getByRole("region", { name: "Two-factor authentication" });
    await twoFactor.getByLabel("Password for two-factor changes").fill(password);
    await twoFactor.getByRole("button", { name: "Enable two-factor authentication" }).click();
    await expect(twoFactor.getByTestId("totp-uri")).toBeVisible();
    await expectAccessible(page);
    await twoFactor.getByLabel("Code from your authenticator").fill(totpCode(await twoFactor.getByTestId("totp-uri").innerText()));
    await twoFactor.getByRole("button", { name: "Confirm code" }).click();
    await expect(twoFactor.getByText("Two-factor authentication is on")).toBeVisible();
    await twoFactor.getByRole("button", { name: "Generate new backup codes" }).click();
    await expect(twoFactor.getByRole("list", { name: "New backup codes" })).toBeVisible();

    await page.getByRole("region", { name: "Passkeys" }).getByLabel("Password to add a passkey").fill(password);
    await page.getByRole("region", { name: "Passkeys" }).getByRole("button", { name: "Add a passkey" }).click();
    await expect(page.getByRole("region", { name: "Passkeys" }).getByRole("listitem")).toHaveCount(1);
    const data = page.getByRole("region", { name: "Your data" });
    await data.getByLabel("Password to confirm").fill(password);
    await data.getByRole("button", { name: "Export my data" }).click();
    await expect(data.getByText(/Export ready/)).toBeVisible();
    await expectAccessible(page);
  });

  test("logout confirmation and its result", async ({ page }) => {
    await registerAndVerify(page, { email: uniqueEmail("a11y-logout") });
    await page.goto("/logout");
    await expect(page.getByText("Log out of this site?")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByRole("heading", { name: "You are logged out" })).toBeVisible();
    await expectAccessible(page);
  });

  test("two-factor step of the login", async ({ page }) => {
    const email = uniqueEmail("a11y-2fa");
    await registerAndVerify(page, { email });
    const twoFactor = page.getByRole("region", { name: "Two-factor authentication" });
    await twoFactor.getByLabel("Password for two-factor changes").fill(password);
    await twoFactor.getByRole("button", { name: "Enable two-factor authentication" }).click();
    await twoFactor.getByLabel("Code from your authenticator").fill(totpCode(await twoFactor.getByTestId("totp-uri").innerText()));
    await twoFactor.getByRole("button", { name: "Confirm code" }).click();
    await expect(twoFactor.getByText("Two-factor authentication is on")).toBeVisible();
    await page.goto("/logout");
    await page.getByRole("button", { name: "Log out" }).click();
    await logIn(page, email);
    await expect(page.getByRole("heading", { name: "Two-factor authentication" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Use a backup code" }).click();
    await expectAccessible(page);
  });

  test("organization members", async ({ page }) => {
    await registerAndVerify(page, { email: uniqueEmail("a11y-org") });
    await page.goto("/organization");
    await page.getByLabel("Organization name").fill("Access Team");
    await page.getByLabel("Organization slug").fill(`access-${Date.now()}`);
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(page.getByRole("heading", { name: "Access Team" })).toBeVisible();
    await page.getByLabel("Invite by email").fill(uniqueEmail("a11y-invited"));
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByRole("list", { name: "Pending invitations" }).getByRole("listitem")).toHaveCount(1);
    await expectAccessible(page);
  });
});
