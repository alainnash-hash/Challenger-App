import { expect, test } from "@playwright/test";
import { signIn } from "./helpers/welcome";

test("home and all four navigation destinations", async ({ page }) => {
  // Signed out, Home is the welcome splash; a signed-in member who isn't linked yet sees the app.
  await signIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();

  for (const [title, path, session] of [
    ["Home", "/", 3],
    ["Missions", "/missions", 4],
    ["Rewards", "/rewards", 5],
    ["Community", "/community", 6],
  ] as const) {
    const link = page.getByRole("link", { name: title, exact: true });
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    if (path === "/") await expect(page.getByRole("heading", { name: "Your progress, in one place" })).toBeVisible();
    else if (path === "/missions") await expect(page.getByRole("tab", { name: "This week" })).toBeVisible();
    else if (path === "/rewards") await expect(page.locator(".rewards-balance")).toBeVisible();
    // Not linked yet: no post box at all (QA, 11 Dec: a greyed-out one looked tappable), the card says why.
    else if (path === "/community") {
      // (The fixture can't read the members table, so this may be the error card with Try again; either way, no box.)
      await expect(page.locator(".community-feed .missions-access")).toBeVisible();
      await expect(page.getByRole("button", { name: /Share something with the gym/ })).toHaveCount(0);
    }
    else await expect(page.getByText(`Coming in Session ${session}`, { exact: true })).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.locator('nav [aria-current="page"]')).toHaveCount(1);
  }
});

test("production service worker provides a styled offline shell", async ({ page, context }) => {
  await signIn(page);
  await page.goto("/missions");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("link", { name: "Missions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Missions", exact: true })).toBeVisible();

  const paths = await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.startsWith("ahp-rewards-shell-"));
    if (!name) throw new Error("No offline shell cache found");
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(paths).not.toContain("/missions");
  expect(paths.some((path) => path.startsWith("/api/"))).toBe(false);
  expect(paths.some((path) => path.endsWith(".woff2"))).toBe(true);

  await context.setOffline(true);
  await page.goto("/rewards");
  await expect(page.getByRole("heading", { name: "You are offline", exact: true })).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(14, 15, 18)");
});

test("health route reads the local fixture settings row", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true, db: true, timezone: "Australia/Sydney" });
});
