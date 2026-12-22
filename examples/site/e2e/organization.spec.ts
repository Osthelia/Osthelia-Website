import { expect, newBrowserContext, test, registerAndVerify, uniqueEmail, waitForEmail } from "./helpers.ts";

test("an owner invites a member, who accepts, then changes the role and removes them", async ({ page, browser }) => {
  const ownerEmail = uniqueEmail("owner");
  const memberEmail = uniqueEmail("member");
  await registerAndVerify(page, { email: ownerEmail, name: "Owner" });

  await page.goto("/organization");
  await page.getByLabel("Organization name").fill("Example Team");
  await page.getByLabel("Organization slug").fill(`example-${Date.now()}`);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: "Example Team" })).toBeVisible();
  const members = page.getByRole("list", { name: "Members" });
  await expect(members.getByRole("listitem")).toHaveCount(1);
  await expect(members).toContainText(`${ownerEmail} (owner)`);

  // Cancel one invitation, then send the one that is accepted.
  const invitations = page.getByRole("list", { name: "Pending invitations" });
  await page.getByLabel("Invite by email").fill(uniqueEmail("cancelled"));
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(invitations.getByRole("listitem")).toHaveCount(1);
  await invitations.getByRole("button", { name: /Cancel invitation/ }).click();
  await expect(invitations.getByRole("listitem")).toHaveCount(0);

  await page.getByLabel("Invite by email").fill(memberEmail);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(invitations).toContainText(memberEmail);

  const invitation = await waitForEmail(memberEmail, "invited to join Example Team");
  const guest = await newBrowserContext(browser);
  const guestPage = await guest.newPage();
  await registerAndVerify(guestPage, { email: memberEmail, name: "Member" });
  await guestPage.goto(invitation.link);
  await guestPage.getByRole("button", { name: "Accept the invitation" }).click();
  await expect(guestPage.getByText("You joined the organization.")).toBeVisible();
  await guest.close();

  await page.reload();
  await expect(members.getByRole("listitem")).toHaveCount(2);
  await expect(members).toContainText(`${memberEmail} (member)`);

  await members.getByRole("button", { name: `Make owner: ${memberEmail}` }).click();
  await expect(members).toContainText(`${memberEmail} (owner)`);

  await members.getByRole("button", { name: `Remove ${memberEmail}` }).click();
  await expect(members.getByRole("listitem")).toHaveCount(1);
});

test("a signed-out visitor cannot create an organization", async ({ page }) => {
  await page.goto("/organization");
  await page.getByLabel("Organization name").fill("Nobody");
  await page.getByLabel("Organization slug").fill(`nobody-${Date.now()}`);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.locator("p[role=alert]")).toBeVisible();
});
