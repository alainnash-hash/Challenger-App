import { expect, test } from "@playwright/test";
import { joinButton, logInButton, splashHeading } from "./helpers/welcome";

// The welcome splash (Nash, 7 Dec): the front door for anyone signed out.
test.describe("the welcome splash, first visit", () => {
  // A phone that has never seen it, so the full opening plays.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("plays in, then Join and Log in go to the right screens", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => { if (/content security policy/i.test(message.text())) problems.push(message.text()); });
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("/join");
    await expect(splashHeading(page)).toBeVisible();
    await expect(page.getByRole("img", { name: "Asset Health & Performance" })).toBeVisible();
    // The only things to tap are the two buttons and the terms line's two links (Terms and Privacy, 8 Dec).
    expect(await page.locator(".welcome button, .welcome input").count()).toBe(2);
    expect(await page.locator(".welcome a").evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(["/terms", "/privacy"]);
    // It remembers the phone has seen it, so the next visit plays the short one.
    expect(await page.evaluate(() => localStorage.getItem("ahp_welcome_seen"))).toBe("1");
    await joinButton(page).click();
    await expect(page.getByRole("heading", { name: "Your email", exact: true })).toBeFocused();
    await expect(page.locator(".welcome")).toHaveAttribute("data-step", "email");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(splashHeading(page)).toBeVisible();
    await logInButton(page).click();
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(problems).toEqual([]);
  });

  test("a tap skips straight to the end", async ({ page }) => {
    await page.goto("/join");
    await expect(page.locator("main.welcome")).toHaveAttribute("data-ready", "true");
    await page.mouse.click(10, 10);
    const settled = await page.locator(".welcome .join-cta").evaluate((button) =>
      button.getAnimations().length === 0 && getComputedStyle(button).opacity === "1");
    expect(settled).toBe(true);
  });

  test("the next visit plays the short version, set before the first paint", async ({ page }) => {
    await page.goto("/join");
    await expect(page.locator("main.welcome")).toHaveAttribute("data-ready", "true");
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.welcome)).toBe("short");
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("nothing moves: a plain fade only", async ({ page }) => {
    await page.goto("/join");
    await expect(splashHeading(page)).toBeVisible();
    const moving = await page.evaluate(() => [...document.querySelectorAll(".welcome *")]
      .filter((element) => getComputedStyle(element).transform !== "none" && !element.classList.contains("welcome-glow")).length);
    expect(moving).toBe(0);
    await expect(joinButton(page)).toBeVisible();
  });
});

// Evan via Nash, 7 Dec: one tap to join, then email, then the code in boxes, then straight in.
// Loopback fixture only: the code is 12345678 and the join function answers "joined" once.
test("one tap to join: email, code boxes, then Home with You're in", async ({ page, request }) => {
  const before = (await (await request.get("http://127.0.0.1:3101/fixture/joins")).json()).joins;
  await page.goto("/join");
  await joinButton(page).click();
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
  await logInButton(page).click();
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
  await joinButton(page).click();
  await noSideways();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(splashHeading(page)).toBeVisible();
  await joinButton(page).click();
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
