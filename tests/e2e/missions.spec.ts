import { expect, test } from "@playwright/test";
import { signIn } from "./helpers/welcome";

test("Missions tabs support pointer and keyboard navigation without sample data", async ({ page }) => {
  // Signed out, the tabs send you to sign in (QA, 11 Dec), so this is a signed-in member who isn't linked yet.
  await signIn(page);
  await page.goto("/missions");
  const weekly = page.getByRole("tab", { name: "This week", exact: true });
  const challenges = page.getByRole("tab", { name: "Challenges", exact: true });
  await expect(weekly).toHaveAttribute("aria-selected", "true");
  // The green pill is one element that slides to the selected tab.
  const pill = page.locator(".missions-tab-indicator");
  const under = async (tab: typeof weekly) => {
    const [a, b] = [await pill.boundingBox(), await tab.boundingBox()];
    return !!a && !!b && Math.abs(a.x - b.x) < 2 && Math.abs(a.width - b.width) < 2;
  };
  await expect(pill).toHaveCSS("background-color", "rgb(93, 187, 106)");
  await expect.poll(() => under(weekly)).toBe(true);
  await expect(page.getByLabel("Weekly check-in count unavailable")).toHaveText("—");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText("Lower body strength A")).toHaveCount(0);
  await challenges.click();
  await expect.poll(() => under(challenges)).toBe(true);
  await expect(page.getByRole("tabpanel", { name: "Challenges" })).toBeVisible();
  // No membership linked here, so the tab says so (the season list lives here for a member in the season, Nash 8 Dec).
  await expect(page.getByRole("tabpanel", { name: "Challenges" })).toHaveText("Your challenges will appear once your membership is linked.");
  await expect(page.getByText("Monthly challenge")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Your next workout" })).toHaveCount(0);
  await expect(page.getByText("Free gym merch item")).toHaveCount(0);
  await challenges.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(weekly).toBeFocused();
  await expect(weekly).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(challenges).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(weekly).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.getByRole("link", { name: "Open your account", exact: true }).click();
  await expect(page).toHaveURL("/account");
});
