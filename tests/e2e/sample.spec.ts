import { expect, test } from "@playwright/test";

test("sample page shows the season card and it tilts under the pointer", async ({ page }) => {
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
  // Pressing the water sends a ripple from that point.
  await page.mouse.down();
  await page.mouse.up();
  await expect(card.locator(".underwater-ripple")).toHaveCount(1);
  // Taps elsewhere on the page do not ripple the card.
  await page.mouse.click(2, 2);
  await expect(card.locator(".underwater-ripple")).toHaveCount(1);
  await page.mouse.move(2, 2);
  await expect(card).not.toHaveAttribute("data-tilting");

  // The public pages still show no sample data.
  await page.goto("/");
  await expect(page.getByText("Summer Survivor")).toHaveCount(0);
});
