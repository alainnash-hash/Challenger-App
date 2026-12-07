import { expect, test } from "@playwright/test";

// The water intro is gone (Nash, 7 Dec: the welcome splash is the front door now), so the very first Home on a
// phone opens the walkthrough straight away.
test.describe("a brand-new phone", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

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
