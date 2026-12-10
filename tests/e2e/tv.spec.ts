import { expect, test } from "@playwright/test";

// The gym wall TV against the loopback fixture's sample data. TV_SHOTS=<folder> also saves screenshots of every scene.
const key = "fixture-tv-display-key-not-real-0123456789";
const scenes = ["Gym goal", "This week", "Season", "All time", "Milestones", "Birthdays", "Announcement", "Challenge"];

test("without the key, or with a wrong one, the TV shows only Not available", async ({ page }) => {
  await page.goto("/tv");
  await expect(page.getByText("Not available")).toBeVisible();
  await page.goto("/tv#k=wrong-key");
  await expect(page.getByText("Not available")).toBeVisible();
  await expect(page.locator(".scene")).toHaveCount(0);
});

for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
  test(`at ${size.width}x${size.height} every scene fits the screen, with nothing to click`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const [i, name] of scenes.entries()) {
      // #s=N holds one scene; a fresh load each time so the podium plays its entry.
      await page.goto(`/tv#k=${key}&s=${i + 1}`);
      await page.reload();
      await expect(page.locator(".scene-name")).toHaveText(name);
      await page.waitForTimeout(2600);
      const on = page.locator(".scene.on");
      // Nothing spills off the screen: every element of the scene sits inside the viewport.
      const outside = await on.evaluate((scene) => [...scene.querySelectorAll("*")].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && (box.right > window.innerWidth + 1 || box.bottom > window.innerHeight + 1 || box.left < -1);
      }).map((el) => el.className || el.tagName));
      expect(outside, `${name} spills over`).toEqual([]);
      if (process.env.TV_SHOTS) await page.screenshot({ path: `${process.env.TV_SHOTS}/tv-${size.width}-${i + 1}-${name.toLowerCase().replace(/\W+/g, "-")}.png` });
    }
    // A wall screen: no links or buttons anywhere.
    await expect(page.locator("a, button, [role=button], input")).toHaveCount(1); // the app's skip link only
  });
}

test("rotates on its own every 12 seconds", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/tv#k=${key}`);
  await expect(page.locator(".scene-name")).toHaveText("Gym goal");
  await expect(page.locator(".scene-name")).toHaveText("This week", { timeout: 14_000 });
});
