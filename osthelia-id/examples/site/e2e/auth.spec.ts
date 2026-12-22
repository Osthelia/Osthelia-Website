import { countEmails, expect, test, logIn, logOut, password, registerAndVerify, uniqueEmail, waitForEmail } from "./helpers.ts";

test("register, confirm the email, log out and log in again", async ({ page }) => {
  const email = uniqueEmail("register");
  await registerAndVerify(page, { email, name: "Ada Example" });
  await expect(page.getByTestId("profile-email")).toHaveText(email);

  await logOut(page);
  await page.goto("/");
  await expect(page.getByTestId("signed-out")).toBeVisible();

  await logIn(page, email);
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByTestId("signed-in")).toHaveText(`Signed in as ${email}`);
});

test("a wrong password shows the error code", async ({ page }) => {
  const email = uniqueEmail("wrong");
  await registerAndVerify(page, { email });
  await logOut(page);
  await logIn(page, email, "not the password at all");
  await expect(page.locator("p[role=alert]")).toHaveText("INVALID_EMAIL_OR_PASSWORD");
});

test("registering an address that has an account sends the sign-in email instead", async ({ page }) => {
  const email = uniqueEmail("again");
  await registerAndVerify(page, { email });
  await logOut(page);
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill("Someone Else");
  await page.getByLabel("Username").fill(`user${Date.now()}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await waitForEmail(email, "already have an Osthelia account");
});

test("a username can be checked while registering, whatever its case", async ({ page }) => {
  const taken = `Taken${Date.now()}`;
  await registerAndVerify(page, { email: uniqueEmail("taken"), username: taken });
  await logOut(page);

  await page.goto("/register");
  await page.getByLabel("Username").fill(`free${Date.now()}`);
  await page.getByRole("button", { name: "Check username" }).click();
  await expect(page.getByText("Username is available")).toBeVisible();
  await page.getByLabel("Username").fill(taken.toLowerCase());
  await page.getByRole("button", { name: "Check username" }).click();
  await expect(page.getByText("Username is taken")).toBeVisible();
});

test("reset a forgotten password", async ({ page }) => {
  const email = uniqueEmail("reset");
  await registerAndVerify(page, { email });
  await logOut(page);

  await page.goto("/reset-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const { link } = await waitForEmail(email, "Reset your");
  await page.goto(link);
  await page.getByLabel("New password").fill("a brand new passphrase");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();

  await logIn(page, email, "a brand new passphrase");
  await expect(page.getByTestId("signed-in")).toBeVisible();
});

test("the confirmation link can be sent again", async ({ page }) => {
  const email = uniqueEmail("resend");
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill("Not Yet");
  await page.getByLabel("Username").fill(`user${Date.now()}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Register" }).click();
  await waitForEmail(email, "Verify");

  await page.goto("/verify-email");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send the link again" }).click();
  await expect(page.getByText(`We sent the link again to ${email}`)).toBeVisible();
  await expect.poll(() => countEmails(email, "Verify")).toBe(2);
});
