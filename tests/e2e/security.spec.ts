import { expect, test } from "@playwright/test";
import { signIn, splashHeading } from "./helpers/welcome";

const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];

test("pages run under a strict per-request script policy", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));

  // Signed out, the tabs send you to the front door (QA, 11 Dec), so this signs in and starts on Missions.
  await signIn(page);
  const home = await page.goto("/missions");
  const headers = home!.headers();
  const policy = headers["content-security-policy"] ?? "";
  expect(policy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic';/);
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("connect-src 'self'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toMatch(/script-src[^;]*unsafe/);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");

  // The app's own scripts still run: client navigation and the tabs are JavaScript.
  await page.getByRole("link", { name: "Missions", exact: true }).click();
  await page.getByRole("tab", { name: "Challenges", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Challenges" })).toBeVisible();

  // Signed out again (cookies cleared), so /join is the splash with its own nonce'd script.
  await page.context().clearCookies();
  const join = await page.goto("/join");
  const second = join!.headers()["content-security-policy"] ?? "";
  expect(nonceOf(second)).toBeTruthy();
  expect(nonceOf(second)).not.toBe(nonceOf(policy));
  await expect(splashHeading(page)).toBeVisible();
  expect(problems).toEqual([]);

  // Markup injected into the page cannot execute, which is what the policy is for.
  const ran = await page.evaluate(async () => {
    document.body.insertAdjacentHTML("beforeend", "<img src=\"/missing.png\" onerror=\"window.__injected = true\">");
    await new Promise((resolve) => setTimeout(resolve, 500));
    return (window as unknown as { __injected?: boolean }).__injected === true;
  });
  expect(ran).toBe(false);
});

test("API responses and static files keep the fixed security headers", async ({ request }) => {
  for (const path of ["/api/health", "/sw.js", "/manifest.webmanifest"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
  }
});
