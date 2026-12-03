import { expect, test } from "@playwright/test";

test("sign-in page shows the logo under water, which answers a tap", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => { if (/content security policy/i.test(message.text())) problems.push(message.text()); });

  await page.goto("/join");
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Asset Health & Performance" })).toBeVisible();
  await expect(page.locator(".join-water .underwater-water canvas")).toBeVisible();

  // A tap on the water sends out a ripple and leans the water toward it.
  const water = page.locator(".join-water");
  await page.mouse.click(30, 30);
  await expect(water.locator(".underwater-ripple")).toHaveCount(1);
  await expect.poll(() => water.evaluate((el) => el.style.getPropertyValue("--lean-y"))).not.toBe("");

  // The form still works on top of it.
  await page.getByLabel("Email address").fill("member@example.test");
  await expect(page.getByRole("button", { name: "Email me a code" })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(problems).toEqual([]);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the water stays still and taps make no ripple", async ({ page }) => {
    await page.goto("/join");
    await expect(page.locator(".join-water .underwater-water canvas")).toBeVisible();
    await page.mouse.click(30, 30);
    await expect(page.locator(".underwater-ripple")).toHaveCount(0);
  });
});
