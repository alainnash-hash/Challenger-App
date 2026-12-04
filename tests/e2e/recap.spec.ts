import { expect, test } from "@playwright/test";

test("Last week recap shows under the season card and stays dismissed", async ({ page }) => {
  await page.goto("/sample");
  const card = page.getByRole("region", { name: "Last week" });
  await expect(card).toBeVisible();
  await expect(card.getByText(/^Your best week yet: \d+ visits?\.$/)).toBeVisible();
  await expect(card.getByText("+85")).toBeVisible();
  // Quieter than the season card: no water behind it.
  await expect(card.locator("canvas")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);

  const dismiss = card.getByRole("button", { name: "Dismiss last week’s recap" });
  // Rounded: mid-animation the box can measure 43.99997.
  expect(Math.round((await dismiss.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await dismiss.click();
  await expect(card).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".season-card")).toBeVisible();
  await expect(page.getByRole("region", { name: "Last week" })).toHaveCount(0);
});
