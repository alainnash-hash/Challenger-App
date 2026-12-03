import { expect, test } from "@playwright/test";

// This app instance uses a loopback-only fake Auth provider, never real email.
test("PKCE request, session refresh and sign-out through the real SDK", async ({ page, context, request }) => {
  await page.goto("/join");
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const verifierCookies = await context.cookies();
  expect(verifierCookies.some((cookie) => cookie.name.includes("code-verifier"))).toBe(true);
  const callbackResponse = page.waitForResponse((response) => response.url().includes("/auth/callback?code="));
  const callback = await page.goto("/auth/callback?code=fixture-pkce-code");
  expect((await callbackResponse).headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page).toHaveURL("/account");
  await expect(page.getByRole("heading", { name: "You’re signed in" })).toBeVisible();
  await expect(page.getByText(/Gym membership linking is coming next/)).toBeVisible();
  expect(callback?.headers()["cache-control"]).toContain("no-store");
  await page.reload();
  await expect(page.getByRole("heading", { name: "You’re signed in" })).toBeVisible();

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
  await expect(page.getByRole("heading", { name: "You’re signed in" })).toBeVisible();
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
