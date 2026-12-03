import { describe, expect, it } from "vitest";
import { communitySchema, goalRatio, timeAgo } from "./community";

const now = Date.parse("2026-12-03T08:00:00Z");
const post = {
  id: "p1", author: { name: "Jess A.", initials: "JA", colour: "lime" }, postedAt: "2026-12-03T06:00:00Z",
  kind: "milestone", text: "hit an 8-week streak", detail: "unlocked a free PT session", highFives: 14,
};

describe("community display inputs", () => {
  it("accepts posts and fills the defaults", () => {
    const parsed = communitySchema.parse({ posts: [post] });
    expect(parsed.goal).toBeNull();
    expect(parsed.posts[0]?.replies).toEqual([]);
  });
  it.each([
    ["an off-site photo", { ...post, photo: { src: "https://example.test/p.jpg", alt: "x" } }],
    ["a photo with no description", { ...post, photo: { src: "/sample/p.jpg", alt: "" } }],
    ["a time without a zone", { ...post, postedAt: "2026-12-03T06:00:00" }],
    ["an unknown kind", { ...post, kind: "physio" }],
    ["unknown fields", { ...post, email: "member@example.test" }],
  ])("rejects %s", (_label, bad) => {
    expect(communitySchema.safeParse({ posts: [bad] }).success).toBe(false);
  });
});

describe("relative times", () => {
  it.each([
    ["2026-12-03T07:59:30Z", "now"],
    ["2026-12-03T07:55:00Z", "5m"],
    ["2026-12-03T06:00:00Z", "2h"],
    ["2026-11-30T08:00:00Z", "3d"],
    ["2026-11-20T08:00:00Z", "20 Nov"],
    ["2026-12-03T09:00:00Z", "now"],
  ])("%s reads as %s", (then, expected) => {
    expect(timeAgo(then, now, "Australia/Sydney")).toBe(expected);
  });
  it("uses the gym's time zone for older dates", () => {
    // 20 Nov 14:30 UTC is already 21 Nov in Sydney (UTC+11 in summer).
    expect(timeAgo("2026-11-20T14:30:00Z", now, "Australia/Sydney")).toBe("21 Nov");
  });
});

describe("gym goal", () => {
  it("fills the bar in proportion and never past full", () => {
    expect(goalRatio(812, 1000)).toBeCloseTo(0.812);
    expect(goalRatio(1200, 1000)).toBe(1);
    expect(goalRatio(5, 0)).toBe(0);
  });
});
