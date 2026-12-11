import { expect, test } from "@playwright/test";

// QA, 11 Dec: an unknown address gets the app's own 404, styled, with a way back, and nothing blocked by the policy.
test("an unknown address shows the branded 404 with a way back Home, with no policy errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || /content security policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Asset Health & Performance" })).toBeVisible();
  // Styled by the app's stylesheet: the dark background and the lime button.
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(14, 15, 18)");
  const home = page.getByRole("link", { name: "Back to Home" });
  expect((await home.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The browser's own 404 console line for the page itself is expected; anything else is not.
  expect(problems.filter((text) => !/status of 404/.test(text))).toEqual([]);
  await home.click();
  // Signed out, Home is the welcome splash.
  await expect(page).toHaveURL("/join");
});
