import { expect, test } from "@playwright/test";

test("code request happy path with delivery mocked in the browser", async ({ page }) => {
  let deliveries = 0;
  await page.route("**/api/auth/email", async (route) => {
    deliveries++;
    expect(route.request().postDataJSON()).toEqual({ email: "member@example.test" });
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  await page.goto("/join");
  await expect(page.getByRole("heading", { name: "Join Summer Survivor", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Join Summer Survivor" }).click();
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

test("private account rejects anonymous access and invalid links fail safely", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL("/join");
  await expect(page.getByRole("heading", { name: "Join Summer Survivor", exact: true })).toBeVisible();
  const response = await page.goto("/auth/callback?error=fixture-private-message&next=https://other.example.test");
  await expect(page).toHaveURL("/join?error=invalid_link");
  await expect(page.getByRole("alert").filter({ hasText: "Request a new code" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("fixture-private-message");
  expect(response?.headers()["cache-control"]).toContain("no-store");
});

test("auth requests are excluded from the offline cache", async ({ page }) => {
  await page.goto("/");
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
