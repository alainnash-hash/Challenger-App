import { expect, test } from "@playwright/test";
import { logInButton, splashHeading } from "./helpers/welcome";

// Pages are kept in the app's memory for 30 s so tab switches are instant
// (next.config staleTimes). On a shared phone, signing out must clear that, so
// the next person never sees the previous member's account (Jimmy, 4 Dec).
test.use({ storageState: { cookies: [], origins: [] } });

test("after sign-out, no previous member's page comes back from the app's cache", async ({ page }) => {
  await page.goto("/join");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  await expect(page).toHaveURL("/account");
  await expect(page.getByText("member@example.test")).toBeVisible();

  // Visit Home and come back, so Account is in the 30-second cache.
  await page.getByRole("link", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByRole("link", { name: "Account and membership" }).click();
  await expect(page.getByText("member@example.test")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/auth/"));
  // Signed out, Home and the tabs are the front door now (QA, 11 Dec): You goes to sign in, and Account shows nobody.
  await page.goto("/you");
  await expect(page).toHaveURL("/join");
  await expect(splashHeading(page)).toBeVisible();
  await expect(page.getByText("member@example.test")).toHaveCount(0);
  await page.goto("/account");
  await expect(page.getByText("member@example.test")).toHaveCount(0);
});
