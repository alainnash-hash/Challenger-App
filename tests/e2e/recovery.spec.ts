import { expect, test, type Page } from "@playwright/test";
import { logInButton, signIn } from "./helpers/welcome";

// "I used the recovery room today" (Nash, 8 and 11 Dec): the tap on Home, the QR poster's page (/recovery) and the
// poster itself. The loopback fixture plays the database (tests/e2e/helpers/start-servers.mjs, /fixture/recovery).
const fixture = "http://127.0.0.1:3101";
const setRecovery = (page: Page, state: string) => page.request.post(`${fixture}/fixture/recovery?state=${state}`);
const logs = async (page: Page) => ((await (await page.request.get(`${fixture}/fixture/recovery`)).json()) as { recoveryLogs: number }).recoveryLogs;
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
const shots = process.env.RECOVERY_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

test.afterEach(async ({ page }) => { await setRecovery(page, "not_linked"); });

test("Home: one tap logs the recovery room, Undo takes it back, and it can be logged again", async ({ page }) => {
  await signIn(page);
  await setRecovery(page, "open");
  await page.goto("/");
  const tap = page.getByRole("button", { name: "I used the recovery room today" });
  await expect(tap).toBeVisible();
  await shot(page, "home-open");
  // The tap re-reads Home's server data in place (QA, 11 Dec: points, ring and bonus card stayed stale): an RSC request.
  const refreshed = page.waitForRequest((request) => request.headers()["rsc"] === "1" && new URL(request.url()).pathname === "/");
  await tap.click();
  await expect(page.getByRole("heading", { name: "Recovery room logged for today" })).toBeVisible();
  await refreshed;
  await expect(page.getByText("+25 points. Enjoy the recovery room.")).toBeVisible();
  await shot(page, "home-logged");
  expect(await logs(page)).toBe(1);
  // Still logged after a reload (the server says so), with Undo.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Recovery room logged for today" })).toBeVisible();
  await page.getByRole("button", { name: "Undo today’s recovery room log" }).click();
  await expect(tap).toBeVisible();
  await tap.click();
  await expect(page.getByRole("heading", { name: "Recovery room logged for today" })).toBeVisible();
  expect(await logs(page)).toBe(2);
  expect(await noSideScroll(page)).toBe(false);
});

test("Home: no tap for a plan without the Recovery Room, or for staff", async ({ page }) => {
  await signIn(page);
  for (const state of ["not_eligible", "staff", "not_linked"]) {
    await setRecovery(page, state);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "I used the recovery room today" })).toHaveCount(0);
  }
});

test("QR page: scanning logs today straight away; again the same day is 'Already logged today'", async ({ page }) => {
  await signIn(page);
  await setRecovery(page, "open");
  await page.goto("/recovery");
  await expect(page.getByRole("heading", { name: "Recovery room logged for today" })).toBeVisible();
  await expect(page.getByText("+25 points. Enjoy the recovery room.")).toBeVisible();
  await shot(page, "qr-logged");
  await page.goto("/recovery");
  await expect(page.getByRole("heading", { name: "Already logged today" })).toBeVisible();
  await shot(page, "qr-already");
  expect(await logs(page)).toBe(1);
  // Undo here works too, and Home is one tap away.
  await page.getByRole("button", { name: "Undo today’s recovery room log" }).click();
  await expect(page.getByRole("button", { name: "I used the recovery room today" })).toBeVisible();
  await page.getByRole("link", { name: "Go to Home" }).click();
  await expect(page).toHaveURL("/");
  expect(await noSideScroll(page)).toBe(false);
});

test("QR page: a plan without the Recovery Room, and staff, are told why and nothing is logged", async ({ page }) => {
  await signIn(page);
  await setRecovery(page, "not_eligible");
  await page.goto("/recovery");
  await expect(page.getByText("Your membership doesn’t include the Recovery Room.")).toBeVisible();
  await shot(page, "qr-not-eligible");
  await setRecovery(page, "staff");
  await page.goto("/recovery");
  await expect(page.getByText("Recovery logging is for members. Staff don’t log it here.")).toBeVisible();
  expect(await logs(page)).toBe(0);
  await page.getByRole("link", { name: "Go to Home" }).click();
  await expect(page).toHaveURL("/");
});

test("QR page signed out: sign in, then straight back to the QR page; not linked yet: link first", async ({ page }) => {
  await page.goto("/recovery");
  await expect(page).toHaveURL("/join?then=recovery");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  await expect(page).toHaveURL("/recovery");
  await expect(page.getByRole("heading", { name: "Link your membership first" })).toBeVisible();
  await shot(page, "qr-link-first");
  // The link isn't set up in the fixture: the button still goes somewhere (Account, with the reason).
  await page.getByRole("button", { name: "Link my membership" }).click();
  await expect(page).toHaveURL(/\/account\?link=[a-z_]+$/);
  // Signed in already, the QR's sign-in page goes straight back to the QR page.
  await page.goto("/join?then=recovery");
  await expect(page).toHaveURL("/recovery");
});

test("the poster: the QR image loads, prints, and downloads", async ({ page }) => {
  await page.goto("/recovery-poster");
  await expect(page.getByRole("heading", { name: "Used the recovery room? Scan to log it." })).toBeVisible();
  const qr = page.getByRole("img", { name: "QR code: log the recovery room in AHP Rewards" });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(900);
  await page.evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed++; }; });
  await page.getByRole("button", { name: "Print the poster" }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  expect(await page.getByRole("link", { name: "Download the QR image" }).getAttribute("href")).toBe("/recovery-qr.png");
  await shot(page, "poster");
  expect(await noSideScroll(page)).toBe(false);
});
