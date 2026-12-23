import { describe, expect, it } from "vitest";
import { milestoneStates, rewardsDashboardSchema, shopItemState, streakTrackRatio, weeksToNext } from "./rewards";

const milestones = [
  { weeks: 4, reward: "Smoothie", claimed: true },
  { weeks: 8, reward: "Free PT session", claimed: false },
  { weeks: 12, reward: "Gym hoodie", claimed: false },
];

describe("rewards display inputs", () => {
  it("accepts a full payload and defaults the lists", () => {
    expect(rewardsDashboardSchema.parse({ points: 0, weeklyStreak: 0 })).toEqual({ points: 0, pointsScope: "all", weeklyStreak: 0, milestones: [], ready: [], shop: [] });
    expect(rewardsDashboardSchema.safeParse({ points: 1240, weeklyStreak: 6, milestones, shop: [
      { id: "shake", name: "Protein shake", cost: 150, look: "photo", image: "/sample/shake.jpg", alt: "Iced protein shake" },
      { id: "pass", name: "Guest pass", cost: 300, look: "pass" },
    ] }).success).toBe(true);
  });
  it.each([
    ["milestones out of order", { milestones: [milestones[1], milestones[0]] }],
    ["an off-site image", { shop: [{ id: "x", name: "X", cost: 10, look: "photo", image: "https://example.test/x.jpg", alt: "x" }] }],
    ["a photo item with no image", { shop: [{ id: "x", name: "X", cost: 10, look: "photo" }] }],
    ["a free item", { shop: [{ id: "x", name: "X", cost: 0, look: "pass" }] }],
    ["unknown fields", { extra: true }],
  ])("rejects %s", (_label, change) => {
    expect(rewardsDashboardSchema.safeParse({ points: 10, weeklyStreak: 1, ...change }).success).toBe(false);
  });
});

describe("streak rewards", () => {
  it("marks claimed, the one next, and the rest", () => {
    expect(milestoneStates(milestones)).toEqual(["claimed", "next", "locked"]);
    expect(milestoneStates(milestones.map((m) => ({ ...m, claimed: true })))).toEqual(["claimed", "claimed", "claimed"]);
    expect(milestoneStates([])).toEqual([]);
  });
  it("places the streak along the track and caps it at the end", () => {
    expect(streakTrackRatio(6, milestones)).toBe(0.5);
    expect(streakTrackRatio(20, milestones)).toBe(1);
    expect(streakTrackRatio(3, [])).toBe(0);
  });
  it("counts the weeks to the next reward, never below zero", () => {
    expect(weeksToNext(6, milestones)).toEqual({ reward: "Free PT session", at: 8, weeks: 2 });
    expect(weeksToNext(9, milestones)).toEqual({ reward: "Free PT session", at: 8, weeks: 0 });
    expect(weeksToNext(13, milestones.map((m) => ({ ...m, claimed: true })))).toBeNull();
  });
});

describe("points shop", () => {
  it("knows what the balance covers and how far short it is", () => {
    expect(shopItemState(1240, 300)).toEqual({ affordable: true, short: 0 });
    expect(shopItemState(1240, 1500)).toEqual({ affordable: false, short: 260 });
    expect(shopItemState(-40, 100)).toEqual({ affordable: false, short: 100 });
  });
});
