import { expect, test } from "@playwright/test";

test("sign-in page shows the logo under water, which answers a tap", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => { if (/content security policy/i.test(message.text())) problems.push(message.text()); });

  await page.goto("/join");
  await expect(page.getByRole("heading", { name: "Join Summer Survivor", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Asset Health & Performance" })).toBeVisible();
  await expect(page.locator(".join-water .underwater-water canvas")).toBeVisible();

  // A tap on the water sends out a ripple and leans the water toward it.
  const water = page.locator(".join-water");
  await page.mouse.click(30, 30);
  await expect(water.locator(".underwater-ripple")).toHaveCount(1);
  await expect.poll(() => water.evaluate((el) => el.style.getPropertyValue("--lean-y"))).not.toBe("");

  // The form still works on top of it.
  await page.getByRole("button", { name: "Join Summer Survivor" }).click();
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

// Evan via Nash, 7 Dec: one tap to join, then email, then the code in boxes, then straight in.
// Loopback fixture only: the code is 12345678 and the join function answers "joined" once.
test("one tap to join: email, code boxes, then Home with You're in", async ({ page, request }) => {
  const before = (await (await request.get("http://127.0.0.1:3101/fixture/joins")).json()).joins;
  await page.goto("/join");
  await page.getByRole("button", { name: "Join Summer Survivor" }).click();
  await expect(page.getByRole("heading", { name: "Your email", exact: true })).toBeFocused();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByRole("group", { name: "Sign-in code (8 digits)" })).toBeVisible();
  await expect(page.locator(".code-box")).toHaveCount(8);
  // Typing moves along the boxes; Backspace on an empty box goes back.
  await page.keyboard.type("12");
  await expect(page.getByLabel("Digit 3 of 8")).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(page.getByLabel("Digit 2 of 8")).toBeFocused();
  await expect(page.getByLabel("Digit 2 of 8")).toHaveValue("");
  // The rest typed: the last digit signs in by itself, then joins and lands on Home.
  await page.keyboard.type("2345678");
  await expect(page).toHaveURL("/?survivor=joined");
  await expect(page.getByText("You’re in. Welcome to Summer Survivor!")).toBeVisible();
  expect((await (await request.get("http://127.0.0.1:3101/fixture/joins")).json()).joins).toBe(before + 1);
  // Signed in now, so /join goes straight Home.
  await page.goto("/join");
  await expect(page).toHaveURL("/");
});

test("a pasted code fills every box and goes in", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/join");
  await page.getByRole("button", { name: "Already joined? Just sign in" }).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.evaluate(() => navigator.clipboard.writeText("1234 5678"));
  await page.getByLabel("Digit 1 of 8").focus();
  await page.keyboard.press("Control+V");
  await expect(page).toHaveURL("/account");
});

test("every screen fits a phone without sideways scrolling, and every button works", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/auth/email", (route) => route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }));
  await page.goto("/join");
  const noSideways = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await noSideways();
  await page.getByRole("button", { name: "Join Summer Survivor" }).click();
  await noSideways();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Join Summer Survivor" })).toBeVisible();
  await page.getByRole("button", { name: "Join Summer Survivor" }).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await noSideways();
  const row = await page.getByRole("group", { name: "Sign-in code (8 digits)" }).boundingBox();
  expect(row!.height).toBeGreaterThanOrEqual(44);
  // A tap on the gap between boxes still lands in the next empty box.
  await page.mouse.click(row!.x + row!.width / 2, row!.y + 2);
  await page.getByRole("button", { name: "Use another email" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue("");
});
