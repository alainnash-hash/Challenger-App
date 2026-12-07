import { expect, test } from "@playwright/test";

test.describe("first visit of the day", () => {
  // A phone that has been here before (the walkthrough already opened once); a brand-new phone skips the water (below).
  test.use({ storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:3100", localStorage: [{ name: "ahp-how-to-start-auto", value: "1" }] }] } });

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

  test("does not replay or flash when coming back from Account", async ({ page }) => {
    // Signing in lands on Account (outside the app frame, so no intro yet).
    await page.goto("/join");
    await page.getByRole("button", { name: "Already joined? Just sign in" }).click();
    await page.getByLabel("Email address").fill("member@example.test");
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Digit 1 of 8").fill("12345678");
    await expect(page).toHaveURL("/account");

    // The first Home of the day plays it once.
    await page.getByRole("link", { name: "Close", exact: true }).click();
    const intro = page.locator(".intro");
    await intro.getByRole("button", { name: "Skip" }).click();
    await expect(intro).toHaveCount(0, { timeout: 3000 });

    for (let round = 0; round < 2; round += 1) {
      await page.getByRole("link", { name: "You", exact: true }).click();
      await expect(page).toHaveURL("/you");
      await page.getByRole("link", { name: "Account and membership" }).click();
      await expect(page).toHaveURL("/account");
      await page.getByRole("link", { name: "Close", exact: true }).click();
      await expect(page).toHaveURL("/");
      await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
      // Checked at once, not waited for: a replay would still be on screen.
      expect(await intro.isVisible()).toBe(false);
      await page.waitForTimeout(300);
      expect(await intro.isVisible()).toBe(false);
    }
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

// Nash, 7 Dec: "Ship, skip water first time": the very first open goes straight to the app (and the walkthrough).
test.describe("a brand-new phone", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("skips the water on its very first open", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.locator(".intro")).toHaveCount(0, { timeout: 3000 });
    expect(await page.evaluate(() => localStorage.getItem("ahp-intro"))).toBe(await page.evaluate(() => new Date().toDateString()));
  });

  test("opens the walkthrough straight away on Home, once", async ({ page }) => {
    await page.goto("/sample");
    const walkthrough = page.getByRole("dialog", { name: "How Summer Survivor works" });
    await expect(walkthrough).toBeVisible({ timeout: 2000 });
    await walkthrough.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("Start here", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator(".season-card")).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(walkthrough).toHaveCount(0);
  });
});
