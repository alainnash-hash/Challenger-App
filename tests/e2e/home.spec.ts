import { expect, test } from "@playwright/test";
import { signIn, splashHeading } from "./helpers/welcome";

test("signed out, Home is the welcome splash, decided on the server", async ({ page }) => {
  const response = await page.goto("/");
  await expect(page).toHaveURL("/join");
  expect(response?.request().redirectedFrom()?.url()).toMatch(/\/$/);
  await expect(splashHeading(page)).toBeVisible();
});

// QA, 11 Dec: the other tabs said "Link your gym membership…" to someone not signed in at all. Now they go to sign in too.
test("signed out, every tab goes to the welcome splash to sign in", async ({ page }) => {
  for (const path of ["/you", "/missions", "/rewards", "/prizes", "/community"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL("/join");
    await expect(splashHeading(page)).toBeVisible();
    await expect(page.getByText(/Link your gym membership|once your gym membership is linked/)).toHaveCount(0);
  }
});

test("Home shows honest empty progress and existing navigation to a member who isn't linked yet", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(page.getByLabel("Points unavailable", { exact: true })).toHaveText("—");
  await expect(page.getByLabel("Weekly streak unavailable", { exact: true })).toHaveText("—");
  await expect(page.getByText("Missions included in your membership will appear here.")).toBeVisible();
  await expect(page.getByText("1,240", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Summer Survivor", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.getByRole("link", { name: "See all", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Missions", exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("link", { name: "Open your account", exact: true }).click();
  await expect(page).toHaveURL("/account");
});

// QA, 11 Dec: "Please try again" had nothing to tap. Try again reads the page again, in place.
test("when Home can't load, Try again reads it again", async ({ page }) => {
  const fixture = "http://127.0.0.1:3101";
  await signIn(page);
  await page.request.post(`${fixture}/fixture/home?state=unavailable`);
  try {
    await page.goto("/");
    await expect(page.getByText("We couldn’t load your progress. Please try again.")).toBeVisible();
    await page.request.post(`${fixture}/fixture/home?state=unlinked`);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Link your gym membership to see your check-ins, streak and points.")).toBeVisible();
    await expect(page).toHaveURL("/");
  } finally {
    await page.request.post(`${fixture}/fixture/home?state=unlinked`);
  }
});
