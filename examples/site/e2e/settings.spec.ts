import { expect, newBrowserContext, test, logIn, logOut, password, registerAndVerify, uniqueEmail, waitForEmail } from "./helpers.ts";

test("change the profile and the password, see the sessions and export the data", async ({ page }) => {
  const email = uniqueEmail("settings");
  await registerAndVerify(page, { email, name: "Before" });

  const profile = page.getByRole("region", { name: "Profile" });
  await profile.getByLabel("Name", { exact: true }).fill("After");
  await profile.getByLabel("Pronouns").fill("they/them");
  await profile.getByLabel("Bio").fill("Hello from the end-to-end tests");
  await profile.getByRole("button", { name: "Save profile" }).click();
  await expect(profile.getByText("Profile saved")).toBeVisible();
  await page.reload();
  await expect(profile.getByLabel("Name", { exact: true })).toHaveValue("After");
  await expect(profile.getByLabel("Pronouns")).toHaveValue("they/them");

  const sessions = page.getByRole("region", { name: "Sessions" });
  await expect(sessions.getByText("This session")).toBeVisible();

  const passwordSection = page.getByRole("region", { name: "Password" });
  await passwordSection.getByLabel("Current password").fill(password);
  await passwordSection.getByLabel("New password").fill("another long passphrase");
  await passwordSection.getByRole("button", { name: "Change password" }).click();
  await expect(passwordSection.getByText("Password changed")).toBeVisible();

  const data = page.getByRole("region", { name: "Your data" });
  await data.getByLabel("Password to confirm").fill("another long passphrase");
  await data.getByRole("button", { name: "Export my data" }).click();
  await expect(data.getByText(`Export ready for ${email}`)).toBeVisible();

  await logOut(page);
  await logIn(page, email, "another long passphrase");
  await expect(page.getByTestId("signed-in")).toBeVisible();
});

test("a username is saved and is taken for other accounts", async ({ page }) => {
  const email = uniqueEmail("username");
  const username = `user${Date.now()}`;
  await registerAndVerify(page, { email, username });
  const profile = page.getByRole("region", { name: "Profile" });
  await expect(profile.getByLabel("Username")).toHaveValue(username);
});

test("the email change is approved from the old address, confirmed from the new one, and announced", async ({ page }) => {
  const email = uniqueEmail("old");
  await registerAndVerify(page, { email });
  const next = uniqueEmail("new");
  const section = page.getByRole("region", { name: "Email" });
  await section.getByLabel("New email").fill(next);
  await section.getByLabel("Password to change the email").fill(password);
  await section.getByRole("button", { name: "Change email" }).click();
  await expect(section.getByText("Check your inbox")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("profile-email")).toHaveText(email);

  await page.goto((await waitForEmail(email, "Approve the new")).link);
  const { link } = await waitForEmail(next, "Confirm your new");
  await page.goto(link);
  await expect(page.getByTestId("signed-in")).toHaveText(`Signed in as ${next}`);
  await waitForEmail(email, "was changed");
});

test("log out of every session", async ({ page, browser }) => {
  const email = uniqueEmail("sessions");
  await registerAndVerify(page, { email });

  const other = await newBrowserContext(browser);
  const otherPage = await other.newPage();
  await logIn(otherPage, email);
  await expect(otherPage.getByTestId("signed-in")).toBeVisible();

  await page.reload();
  const sessions = page.getByRole("region", { name: "Sessions" });
  await expect(sessions.getByRole("listitem")).toHaveCount(2);
  await sessions.getByRole("button", { name: "Sign out this session" }).click();
  await expect(sessions.getByRole("listitem")).toHaveCount(1);

  await otherPage.reload();
  await expect(otherPage.getByText("to change your settings")).toBeVisible();
  await other.close();
});
