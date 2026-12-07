import { describe, expect, it } from "vitest";
import {
  badgeItemSchema, badgeProgressSchema, badges, composeBadges, myBadgesRpcSchema, seenBadgeSchema, streakBadgeWeeks, type BadgeId, type BadgeItem,
} from "./badges";

const ids = Object.keys(badges) as BadgeId[];
const item = (id: BadgeId, over: Partial<BadgeItem> = {}): BadgeItem => ({ id, earned: false, earnedOn: null, seen: true, progress: null, ...over });
const part = (current: number, target: number, unit: "weeks" | "posts" | "sessions" | "visits" | "points") => ({ current, target, remaining: Math.max(target - current, 0), unit });
// What the database sends for a member with nothing earned (the streak badges' progress is left to the app).
const fresh = () => ({
  best: null as BadgeId | null, newest: null as BadgeId | null,
  badges: ids.map((id): BadgeItem => item(id, id === "early-bird" ? { progress: part(0, 5, "visits") } : id === "core-mission" ? { progress: part(0, 8, "weeks") }
    : id === "contributor" ? { progress: part(0, 10, "posts") } : id === "first-post" ? { progress: part(0, 1, "posts") } : {})),
});
const compose = (answer = fresh(), streak: number | null = null) => composeBadges(myBadgesRpcSchema.parse(answer), streak);
const byId = (result: ReturnType<typeof compose>, id: BadgeId) => result.badges.find((b) => b.id === id)!;

describe("the badge answer", () => {
  it("is exactly eleven badges, in the order of the badge list, and nothing else", () => {
    expect(myBadgesRpcSchema.safeParse(fresh()).success).toBe(true);
    expect(myBadgesRpcSchema.safeParse({ ...fresh(), badges: fresh().badges.slice(1) }).success).toBe(false);
    expect(myBadgesRpcSchema.safeParse({ ...fresh(), extra: 1 }).success).toBe(false);
    expect(myBadgesRpcSchema.safeParse({ ...fresh(), best: "gold-star" }).success).toBe(false);
  });
  it("items and progress are strict: a known id, a real date, whole counts, a known unit", () => {
    expect(badgeItemSchema.safeParse(item("streak-4")).success).toBe(true);
    expect(badgeItemSchema.safeParse({ ...item("streak-4"), id: "nope" }).success).toBe(false);
    expect(badgeItemSchema.safeParse({ ...item("streak-4"), earnedOn: "5 Dec" }).success).toBe(false);
    expect(badgeItemSchema.safeParse({ ...item("streak-4"), extra: true }).success).toBe(false);
    expect(badgeProgressSchema.safeParse(part(1, 4, "weeks")).success).toBe(true);
    expect(badgeProgressSchema.safeParse({ ...part(1, 4, "weeks"), also: part(10, 600, "points") }).success).toBe(true);
    expect(badgeProgressSchema.safeParse({ ...part(1, 4, "weeks"), also: { ...part(1, 4, "weeks"), also: part(1, 2, "weeks") } }).success).toBe(false);
    expect(badgeProgressSchema.safeParse({ ...part(1, 4, "weeks"), unit: "miles" }).success).toBe(false);
    expect(badgeProgressSchema.safeParse({ current: 1.5, target: 4, remaining: 2, unit: "weeks" }).success).toBe(false);
    expect(badgeProgressSchema.safeParse({ current: 1, target: 4, remaining: 2.5, unit: "weeks" }).success).toBe(false);
    expect(badgeProgressSchema.safeParse({ ...part(1, 0, "weeks") }).success).toBe(false);
    expect(badgeProgressSchema.safeParse({ ...part(-1, 4, "weeks") }).success).toBe(false);
  });
  it("what a member sends when they have looked at a badge: one known id, nothing else", () => {
    expect(seenBadgeSchema.safeParse({ badge: "streak-4" }).success).toBe(true);
    expect(seenBadgeSchema.safeParse({ badge: "gold-star" }).success).toBe(false);
    expect(seenBadgeSchema.safeParse({ badge: "streak-4", member: "x" }).success).toBe(false);
    expect(seenBadgeSchema.safeParse({}).success).toBe(false);
  });
});

describe("the streak badges' progress", () => {
  it("comes from the member's weekly streak: how far, how many to go, in weeks, never past the target", () => {
    const result = compose(fresh(), 6);
    expect(byId(result, "streak-4").progress).toEqual({ current: 4, target: 4, remaining: 0, unit: "weeks" });
    expect(byId(result, "streak-8").progress).toEqual({ current: 6, target: 8, remaining: 2, unit: "weeks" });
    expect(byId(result, "streak-52").progress).toEqual({ current: 6, target: 52, remaining: 46, unit: "weeks" });
    expect(Object.keys(streakBadgeWeeks)).toEqual(["streak-4", "streak-8", "streak-12", "streak-26", "streak-52"]);
  });
  it("is left null when the streak can't be read (no wrong number is shown)", () => {
    const result = compose(fresh(), null);
    for (const id of Object.keys(streakBadgeWeeks) as BadgeId[]) expect(byId(result, id).progress).toBeNull();
  });
  it("a streak of 0 is a real number: 0 of 4", () => {
    expect(byId(compose(fresh(), 0), "streak-4").progress).toEqual({ current: 0, target: 4, remaining: 4, unit: "weeks" });
  });
  it("an earned streak badge keeps no progress, and the others' progress is not touched", () => {
    const answer = fresh();
    answer.badges = answer.badges.map((b) => (b.id === "streak-4" ? item("streak-4", { earned: true, earnedOn: "2026-12-20", seen: false }) : b));
    const result = compose(answer, 9);
    expect(byId(result, "streak-4")).toEqual(item("streak-4", { earned: true, earnedOn: "2026-12-20", seen: false }));
    expect(byId(result, "early-bird").progress).toEqual(part(0, 5, "visits"));
  });
});

describe("next up", () => {
  it("is the one or two closest, by the share still to do", () => {
    const answer = fresh();
    answer.badges = answer.badges.map((b) => (b.id === "contributor" ? item("contributor", { progress: part(9, 10, "posts") }) : b.id === "core-mission" ? item("core-mission", { progress: part(6, 8, "weeks") }) : b));
    expect(compose(answer, 0).nextUp).toEqual(["contributor", "core-mission"]);
  });
  it("lists at most one streak badge, the nearest, so 4 weeks and 8 weeks aren't side by side", () => {
    const result = compose(fresh(), 3);
    expect(result.nextUp.filter((id) => id.startsWith("streak"))).toEqual(["streak-4"]);
    expect(result.nextUp).toHaveLength(2);
  });
  it("a streak badge that is reached but not recorded yet (0 left) is not next up; the next streak badge is", () => {
    const result = compose(fresh(), 5);
    expect(byId(result, "streak-4").progress!.remaining).toBe(0);
    expect(result.nextUp).not.toContain("streak-4");
    expect(result.nextUp).toContain("streak-8");
  });
  it("never lists an earned badge, or one with no progress to show", () => {
    const answer = fresh();
    answer.badges = answer.badges.map((b) => (b.id === "first-post" ? item("first-post", { earned: true, earnedOn: "2026-12-20", seen: false }) : b));
    const result = compose(answer, null);
    expect(result.nextUp).not.toContain("first-post");
    expect(result.nextUp.every((id) => byId(result, id).progress !== null)).toBe(true);
    expect(result.nextUp.every((id) => !id.startsWith("streak"))).toBe(true);
  });
  it("is empty when everything is earned", () => {
    const answer = fresh();
    answer.badges = ids.map((id) => item(id, { earned: true, earnedOn: "2026-12-20", seen: true }));
    expect(compose(answer, 60).nextUp).toEqual([]);
  });
  it("breaks ties the same way every time (by what is left, then the id)", () => {
    const answer = fresh();
    answer.badges = answer.badges.map((b) => (b.id === "early-bird" ? item("early-bird", { progress: part(0, 5, "visits") }) : b.id === "core-mission" ? item("core-mission", { progress: part(0, 8, "weeks") }) : b));
    const first = compose(answer, null).nextUp;
    expect(first).toEqual(compose(answer, null).nextUp);
    // 0 of 1 (first post) is the same share (all still to do) as the rest, but the least left comes first.
    expect(first[0]).toBe("first-post");
  });
  it("carries the best and newest the database chose, unchanged", () => {
    const answer = { ...fresh(), best: "streak-26" as const, newest: "first-post" as const };
    const result = compose(answer, 1);
    expect([result.best, result.newest]).toEqual(["streak-26", "first-post"]);
  });
});
