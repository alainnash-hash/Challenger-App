import { expect, test, type Page } from "@playwright/test";

// The gym wall TV against the loopback fixture's sample data. TV_SHOTS=<folder> also saves screenshots of every scene.
const key = "fixture-tv-display-key-not-real-0123456789";
const scenes = ["Gym goal", "This week", "Season", "All time", "Milestones", "Birthdays", "Announcement", "Challenge"];

test("without the key, or with a wrong one, the TV shows only Not available", async ({ page }) => {
  await page.goto("/tv");
  await expect(page.getByText("Not available")).toBeVisible();
  await page.goto("/tv#k=wrong-key");
  await expect(page.getByText("Not available")).toBeVisible();
  await expect(page.locator(".scene")).toHaveCount(0);
});

// 16:9 screens, plus a browser window with its bars showing (shorter than 16:9): Nash's first look was one of those.
const sizes = [{ width: 1920, height: 1080 }, { width: 1600, height: 900 }, { width: 1280, height: 720 }, { width: 1600, height: 760 }];
const fixture = "http://127.0.0.1:3101/fixture/tv-people";

// Opens one scene (#s=N holds it; a fresh load so the podium plays its entry) and checks nothing in it spills out of
// the stage (between the top bar and the progress dots) and the page can't scroll. TV_SHOTS=<folder> saves a screenshot.
async function checkScene(page: Page, size: { width: number; height: number }, index: number, shot: string) {
  await page.goto(`/tv#k=${key}&s=${index + 1}`);
  await page.reload();
  await expect(page.locator(".scene-name")).toHaveText(scenes[index]!);
  await page.waitForTimeout(2600);
  const outside = await page.locator(".scene.on").evaluate((scene) => {
    const stage = scene.parentElement!.getBoundingClientRect();
    return [...scene.querySelectorAll("*")].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && (box.bottom > stage.bottom + 1 || box.top < stage.top - 1 || box.right > stage.right + 1 || box.left < stage.left - 1);
    }).map((el) => String(el.className || el.tagName));
  });
  expect(outside, `${scenes[index]} at ${size.width}x${size.height} spills over`).toEqual([]);
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight && document.scrollingElement!.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.TV_SHOTS) await page.screenshot({ path: `${process.env.TV_SHOTS}/${shot}.png` });
}

for (const size of sizes) {
  test(`at ${size.width}x${size.height} every scene fits the screen, with nothing to click`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const [i, name] of scenes.entries()) await checkScene(page, size, i, `tv-${size.width}x${size.height}-${i + 1}-${name.toLowerCase().replace(/\W+/g, "-")}`);
    // A wall screen: no links or buttons anywhere.
    await expect(page.locator("a, button, [role=button], input")).toHaveCount(1); // the app's skip link only
  });
}

test("the week and season boards show with 0, 1 or 4 people, empty places as skeletons, and still fit", async ({ page, request }) => {
  test.setTimeout(300_000);
  try {
    for (const people of [0, 1, 4, 10]) {
      await request.post(`${fixture}?n=${people}`);
      for (const size of sizes.slice(0, 3)) {
        await page.setViewportSize(size);
        for (const index of [1, 2]) {
          await checkScene(page, size, index, `board-${people}-people-${size.width}x${size.height}-${scenes[index]!.toLowerCase().replace(/\W+/g, "-")}`);
          const on = page.locator(".scene.on");
          await expect(on.locator(".step")).toHaveCount(3);
          await expect(on.locator(".step.ghost")).toHaveCount(Math.max(0, 3 - people));
          await expect(on.locator(".rest .r")).toHaveCount(7);
          await expect(on.locator(".rest .r.skel")).toHaveCount(Math.min(7, 10 - Math.max(people, 3)));
          await expect(on.getByText("Could be you")).toHaveCount(0);
        }
      }
    }
  } finally { await request.post(fixture, { params: {} }); }
});

test("this week's wins: one card a person, named by the badge, with how many more", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`/tv#k=${key}&s=5`);
  const cards = page.locator(".scene.on .card");
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toContainText("Timothy");
  await expect(cards.first()).toContainText("12-week streak · +4 more");
  await expect(cards.filter({ hasText: "earned" })).toHaveCount(0);
});

test("rotates on its own every 12 seconds", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/tv#k=${key}`);
  await expect(page.locator(".scene-name")).toHaveText("Gym goal");
  await expect(page.locator(".scene-name")).toHaveText("This week", { timeout: 14_000 });
});
