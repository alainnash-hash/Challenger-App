import { expect, test } from "@playwright/test";
import { logInButton } from "./helpers/welcome";

// This app instance uses a loopback-only fake Auth provider, never real email.
test("email code sign-in, session refresh and sign-out through the real SDK", async ({ page, context, request }) => {
  await page.goto("/join");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();

  // A wrong code is refused (it submits by itself once all 8 boxes are full) and the member can try again.
  await page.getByLabel("Digit 1 of 8").fill("00000000");
  await expect(page.getByRole("alert").filter({ hasText: "didn’t work" })).toBeVisible();
  await expect(page.getByLabel("Digit 1 of 8")).toBeFocused();
  const checked = page.waitForResponse((response) => response.url().endsWith("/api/auth/verify"));
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  expect((await checked).headers()["cache-control"]).toContain("no-store");
  await expect(page).toHaveURL("/account");
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText("member@example.test")).toBeVisible();
  await expect(page.getByText("Not linked yet")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

  const sessionCookie = (await context.cookies()).find((cookie) => cookie.name.endsWith("-auth-token"));
  expect(sessionCookie?.value.startsWith("base64-")).toBe(true);
  // Page scripts can never read the session, and it is not sent on cross-site requests.
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");
  expect(await page.evaluate(() => document.cookie)).not.toContain("auth-token");
  const stored = JSON.parse(Buffer.from(sessionCookie!.value.slice(7), "base64url").toString());
  stored.expires_at = Math.floor(Date.now() / 1000) - 60;
  await context.addCookies([{ ...sessionCookie!, value: "base64-" + Buffer.from(JSON.stringify(stored)).toString("base64url") }]);
  const refreshed = await page.reload();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  expect(refreshed?.headers()["cache-control"]).toContain("no-store");
  const stats = await request.get("http://127.0.0.1:3101/fixture/stats");
  expect((await stats.json()).refreshes).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL("/join?status=signed_out");
  await expect(page.getByRole("status")).toContainText("signed out on this device");
  await page.goto("/account");
  await expect(page).toHaveURL("/join");
  await page.goto("/auth/callback?code=fixture-pkce-code");
  await expect(page).toHaveURL("/join?error=invalid_link");
});

// The bottom nav loads Home and Missions with their member data in advance, Rewards and Community without
// (Nash, 8 Dec: "lets do 2 first"), and Home and Missions read in one call (my_home): 18 requests to Supabase in this
// fixture for one Home view (about 50 with separate reads, 86 with all four tabs).
// This keeps it from growing unnoticed.
test("a Home view stays within its Supabase request budget", async ({ page, request }) => {
  await page.goto("/join");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  await expect(page).toHaveURL("/account");
  const before = await (await request.get("http://127.0.0.1:3101/fixture/stats")).json();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  const after = await (await request.get("http://127.0.0.1:3101/fixture/stats")).json();
  expect(after.requests - before.requests).toBeLessThanOrEqual(25);
});

// Supabase counts refreshes per address, and every member's refresh comes from our server, so at launch a busy
// 5 minutes can answer 429. Supabase's own client then deletes the session (8 Dec). A rate limit must never sign out.
test("a rate-limited refresh keeps the member signed in, and the next visit refreshes", async ({ page, context, request }) => {
  await page.goto("/join");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  await expect(page).toHaveURL("/account");
  const cookie = (await context.cookies()).find((c) => c.name.endsWith("-auth-token"))!;
  const stored = JSON.parse(Buffer.from(cookie.value.slice(7), "base64url").toString());
  stored.expires_at = Math.floor(Date.now() / 1000) - 60;
  await context.addCookies([{ ...cookie, value: "base64-" + Buffer.from(JSON.stringify(stored)).toString("base64url") }]);
  await request.post("http://127.0.0.1:3101/fixture/refresh-limit?on=1");
  try {
    await page.goto("/account");
    await expect(page).not.toHaveURL(/\/join/);
    expect((await context.cookies()).some((c) => c.name.endsWith("-auth-token"))).toBe(true);
    // Home says it couldn't load and to try again, never the welcome screen or a 0 (Jimmy, 8 Dec).
    await page.goto("/");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("alert").filter({ hasText: "We couldn’t load your progress. Please try again." })).toBeVisible();
    await expect(page.getByLabel("Points unavailable")).toBeVisible();
  } finally { await request.post("http://127.0.0.1:3101/fixture/refresh-limit?on=0"); }
  const before = (await (await request.get("http://127.0.0.1:3101/fixture/stats")).json()).refreshes;
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  expect((await (await request.get("http://127.0.0.1:3101/fixture/stats")).json()).refreshes).toBeGreaterThan(before);
});
