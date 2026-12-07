import { expect, type Page } from "@playwright/test";

// The welcome splash (the front door for anyone signed out, Nash 7 Dec). Its words follow the season
// (src/config/welcome.ts), so these match either version.
export const splashHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: /^(Survive the summer\. Earn your rewards\.|Train\. Earn\. Get rewarded\.)$/ });
export const joinButton = (page: Page) => page.getByRole("button", { name: /^Join (Summer Survivor|AHP Rewards)$/ });
export const logInButton = (page: Page) => page.getByRole("button", { name: "I’m already a member, log in" });

// Signs in through the loopback fixture (code 12345678); a member who isn't linked lands on Account.
export async function signIn(page: Page) {
  await page.goto("/join");
  await logInButton(page).click();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Digit 1 of 8").fill("12345678");
  await expect(page).toHaveURL("/account");
}
