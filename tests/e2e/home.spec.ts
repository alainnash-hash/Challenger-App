import { expect, test } from "@playwright/test";
import { signIn, splashHeading } from "./helpers/welcome";

test("signed out, Home is the welcome splash, decided on the server", async ({ page }) => {
  const response = await page.goto("/");
  await expect(page).toHaveURL("/join");
  expect(response?.request().redirectedFrom()?.url()).toMatch(/\/$/);
  await expect(splashHeading(page)).toBeVisible();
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
