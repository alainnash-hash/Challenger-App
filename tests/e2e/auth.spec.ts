import { expect, test } from "@playwright/test";
import { joinButton, splashHeading } from "./helpers/welcome";

test("code request happy path with delivery mocked in the browser", async ({ page }) => {
  let deliveries = 0;
  await page.route("**/api/auth/email", async (route) => {
    deliveries++;
    expect(route.request().postDataJSON()).toEqual({ email: "member@example.test" });
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  await page.goto("/join");
  await expect(splashHeading(page)).toBeVisible();
  await joinButton(page).click();
  await page.getByLabel("Email address").fill("MEMBER@EXAMPLE.TEST");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await expect(page.getByLabel("Digit 1 of 8")).toBeFocused();
  await expect(page.getByRole("button", { name: /Resend code in 0:5\d|Resend code in 1:00/ })).toBeDisabled();
  expect(deliveries).toBe(1);
  expect(page.url()).not.toContain("example.test");
  await page.getByRole("button", { name: "Use another email" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue("");
});

for (const [width, colorScheme] of [[390, "dark"], [1440, "light"]] as const) {
  test(`an existing code is reachable after a rate limit at ${width}px in ${colorScheme} mode`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    let deliveries = 0;
    await page.route("**/api/auth/email", async (route) => {
      deliveries++;
      await route.fulfill({ status: 429, json: { error: "Please wait before requesting another code." } });
    });
    await page.goto("/join");
    await joinButton(page).click();
    await page.getByLabel("Email address").fill("member@example.test");
    await page.getByLabel("Email address").press("Enter");
    const recovery = page.getByRole("button", { name: "Enter an existing code" });
    await expect(recovery).toBeVisible();
    await page.getByLabel("Email address").focus();
    // Joining: the board tick (pre-ticked) comes next, then the recovery button.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("checkbox", { name: "Show me on the gym board & TV" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(recovery).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Digit 1 of 8")).toBeFocused();
    await expect(page.getByText("Use the latest code from your email.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Resend code in/ })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(deliveries).toBe(1);
  });
}

test("private account rejects anonymous access and invalid links fail safely", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL("/join");
  await expect(splashHeading(page)).toBeVisible();
  const response = await page.goto("/auth/callback?error=fixture-private-message&next=https://other.example.test");
  await expect(page).toHaveURL("/join?error=invalid_link");
  await expect(page.getByRole("alert").filter({ hasText: "Request a new code" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("fixture-private-message");
  expect(response?.headers()["cache-control"]).toContain("no-store");
});

test("auth requests are excluded from the offline cache", async ({ page }) => {
  await page.goto("/missions");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto("/join");
  const cached = await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.startsWith("ahp-rewards-shell-"));
    if (!name) throw new Error("No offline shell cache found");
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cached).not.toContain("/");
  expect(cached).not.toContain("/join");
  expect(cached).not.toContain("/account");
  expect(cached.some((path) => path.startsWith("/auth/") || path.startsWith("/api/"))).toBe(false);
});

// Nash, 10 Dec ("yes"): an email the gym doesn't have is told so on the spot, and stays on the email step.
test("an email the gym doesn't have is told so, with no code step", async ({ page }) => {
  await page.route("**/api/auth/email", (route) => route.fulfill({ status: 404, contentType: "application/json",
    body: JSON.stringify({ error: "fixture-server-words" }) }));
  await page.goto("/join");
  await joinButton(page).click();
  await page.getByLabel("Email address").fill("stranger@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.locator("#sign-in-error")).toHaveText("We can’t find that email at AHP. Use the email you gave the gym, or ask at the desk.");
  await expect(page.getByRole("heading", { name: "Enter your code" })).toHaveCount(0);
  await expect(page.getByLabel("Email address")).toHaveValue("stranger@example.test");
});
