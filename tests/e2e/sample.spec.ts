import { expect, test } from "@playwright/test";
import { signIn } from "./helpers/welcome";

test("sample page shows the season card and it tilts under the pointer", async ({ page }) => {
  // Signed in (not linked), so Rewards and Missions open rather than sending you to sign in (QA, 11 Dec).
  await signIn(page);
  await page.goto("/sample");
  await expect(page.getByRole("note")).toContainText("Sample data for design review");
  const card = page.locator(".season-card");
  await expect(card.getByRole("heading", { name: "Summer Survivor" })).toBeVisible();
  // The lagoon water is drawn live behind the card.
  await expect(card.locator(".season-water .underwater-water canvas")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);

  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2, { steps: 5 });
  await expect(card).toHaveAttribute("data-tilting", "");
  await page.mouse.move(2, 2);
  await expect(card).not.toHaveAttribute("data-tilting");
  // A tap anywhere on the card opens Rewards (Nash, 7 Dec: the card is one big link to the prizes).
  await page.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.2);
  await expect(page).toHaveURL("/rewards");

  // The public pages still show no sample data.
  await page.goto("/missions");
  await expect(page.getByText("Summer Survivor")).toHaveCount(0);
});
