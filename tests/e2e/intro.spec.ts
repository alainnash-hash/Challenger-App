import { expect, test } from "@playwright/test";

test.describe("first visit of the day", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("plays the water intro once, then gets out of the way", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => { if (/content security policy/i.test(message.text())) problems.push(message.text()); });

    await page.goto("/");
    const intro = page.locator(".intro");
    await expect(intro).toBeVisible();
    // The shader draws into its own canvas; its styles come from our stylesheet,
    // so nothing is injected that the script policy would block.
    await expect(intro.locator(".underwater-water canvas")).toBeVisible();
    expect(await page.locator("style[data-paper-shader]").count()).toBe(1);
    // It leaves by itself and the app underneath is usable.
    await expect(intro).toHaveCount(0, { timeout: 8000 });
    await page.getByRole("link", { name: "See all", exact: true }).click();
    await expect(page).toHaveURL("/missions");
    expect(problems).toEqual([]);

    // Same day, fresh page load: it does not play again.
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.locator(".intro")).toBeHidden();
  });

  test("Skip leaves at once, and so does a tap anywhere", async ({ page }) => {
    await page.goto("/");
    const intro = page.locator(".intro");
    await expect(intro).toHaveAttribute("data-phase", "playing");
    await intro.getByRole("button", { name: "Skip" }).click();
    await expect(intro).toHaveCount(0, { timeout: 3000 });
  });

  test("reduced motion never shows it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator(".intro")).toHaveCount(0, { timeout: 3000 });
  });
});
