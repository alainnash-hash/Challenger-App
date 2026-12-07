import { describe, expect, it } from "vitest";
import type { BadgeProgress } from "./badges";
import { allBadges, badgeHow, earnedBadges, earnedDate, nextUp, ratio, remainingText, unseenQueue, type BadgeStatus } from "./badge-view";

const badge = (id: BadgeStatus["id"], extra: Partial<BadgeStatus> = {}): BadgeStatus => ({ id, earned: false, earnedOn: null, seen: true, progress: null, ...extra });
const earned = (id: BadgeStatus["id"], earnedOn: string, extra: Partial<BadgeStatus> = {}) => badge(id, { earned: true, earnedOn, ...extra });
const prog = (current: number, target: number, unit: BadgeProgress["unit"] = "weeks", also?: BadgeProgress): BadgeProgress => ({ current, target, remaining: target - current, unit, ...(also ? { also: { current: also.current, target: also.target, remaining: also.remaining, unit: also.unit } } : {}) });

describe("progress in words", () => {
  it("says how many more, singular for one", () => {
    expect(remainingText(prog(2, 4))).toBe("2 more weeks");
    expect(remainingText(prog(7, 8))).toBe("1 more week");
    expect(remainingText(prog(7, 10, "sessions"))).toBe("3 more sessions");
    expect(remainingText(prog(9, 10, "sessions"))).toBe("1 more session");
    expect(remainingText(prog(3.2, 5, "posts"))).toBe("2 more posts");
    expect(remainingText(prog(3, 5, "visits"))).toBe("2 more visits");
  });
  it("is a share of the way there, kept between none and all", () => {
    expect(ratio(prog(2, 4))).toBe(0.5);
    expect(ratio(prog(9, 4))).toBe(1);
    expect(ratio(prog(0, 4))).toBe(0);
  });
});

describe("what each badge is for", () => {
  it("says the streak length from the id, and everything else from the badge's own target", () => {
    expect(badgeHow(badge("streak-4"))).toBe("Keep your weekly streak going for 4 weeks. Holiday weeks are protected.");
    expect(badgeHow(badge("streak-52"))).toContain("52 weeks");
    expect(badgeHow(badge("contributor", { progress: prog(3, 10, "posts") }))).toBe("Make 10 posts in Community. Replies don’t count.");
    expect(badgeHow(badge("contributor", { progress: prog(3, 12, "posts") }))).toContain("12 posts");
    expect(badgeHow(badge("early-bird", { progress: prog(0, 5, "visits") }))).toBe("Check in at the gym or recovery before 7am on 5 different days.");
    expect(badgeHow(badge("core-mission", { progress: prog(2, 8) }))).toContain("8 different weeks");
    expect(badgeHow(badge("monthly-challenge", { progress: prog(2, 4, "visits") }))).toContain("at least 4 visits");
    expect(badgeHow(badge("first-post"))).toBe("Make your first post in Community. Replies don’t count.");
  });
  it("reads Summer Survivor's two numbers from progress and also, never from the copy", () => {
    expect(badgeHow(badge("summer-survivor", { progress: prog(6, 20, "sessions", prog(120, 600, "points")) }))).toBe("Reach 20 sessions and 600 points in Summer Survivor.");
    expect(badgeHow(badge("summer-survivor", { progress: prog(6, 12, "sessions", prog(120, 400, "points")) }))).toBe("Reach 12 sessions and 400 points in Summer Survivor.");
  });
  it("leaves out a number it can't read rather than guess one", () => {
    for (const id of ["contributor", "core-mission", "monthly-challenge", "summer-survivor"] as const) {
      expect(badgeHow(badge(id))).not.toMatch(/\d/);
    }
    // Early bird: 7am is the rule itself; how many days is the badge's own target, so no count is printed without it.
    expect(badgeHow(badge("early-bird"))).toBe("Check in at the gym or recovery before 7am, on different days.");
  });
});

describe("what the member sees", () => {
  const list = [
    earned("streak-4", "2026-12-20"), earned("first-post", "2026-12-08"), earned("early-bird", "2026-12-20"),
    badge("streak-8", { progress: prog(6, 8) }), badge("streak-12", { progress: prog(6, 12) }), badge("contributor", { progress: prog(1, 5, "posts") }),
    badge("core-mission"), badge("summer-survivor", { progress: prog(20, 20, "sessions") }),
  ];

  it("lists the earned ones newest first (ties in the usual order)", () => {
    expect(earnedBadges(list).map((b) => b.id)).toEqual(["streak-4", "early-bird", "first-post"]);
  });

  it("offers the one or two closest, never an earned or finished or progress-less one", () => {
    expect(nextUp(list).map((b) => b.id)).toEqual(["streak-8", "streak-12"]);
    expect(nextUp(list, [], 1).map((b) => b.id)).toEqual(["streak-8"]);
    expect(nextUp(list, [], 3).map((b) => b.id)).toEqual(["streak-8", "streak-12", "contributor"]);
    expect(nextUp([earned("streak-4", "2026-12-20", { progress: prog(4, 4) })])).toEqual([]);
    expect(nextUp([])).toEqual([]);
  });

  it("uses the server's own next-up list when it sends one, skipping any that can't be shown", () => {
    expect(nextUp(list, ["contributor", "streak-12"]).map((b) => b.id)).toEqual(["contributor", "streak-12"]);
    expect(nextUp(list, ["streak-4", "core-mission", "streak-12"]).map((b) => b.id)).toEqual(["streak-12"]);
    // Nothing usable in the server's list: work it out.
    expect(nextUp(list, ["streak-4"]).map((b) => b.id)).toEqual(["streak-8", "streak-12"]);
  });

  it("breaks a tie by fewest left, then the usual order", () => {
    const tie = [badge("streak-12", { progress: prog(6, 12) }), badge("streak-8", { progress: prog(4, 8) }), badge("contributor", { progress: prog(2.5, 5, "posts") })];
    expect(nextUp(tie, [], 3).map((b) => b.id)).toEqual(["contributor", "streak-8", "streak-12"]);
  });

  it("makes the full grid: earned first, then every other badge in the usual order, even ones the server didn't list", () => {
    const grid = allBadges([earned("first-post", "2026-12-08"), badge("streak-8", { progress: prog(1, 8) })]);
    expect(grid).toHaveLength(11);
    expect(grid[0]!.id).toBe("first-post");
    expect(grid.slice(1).every((b) => !b.earned)).toBe(true);
    expect(grid.slice(1).map((b) => b.id)).toEqual(["streak-4", "streak-8", "streak-12", "streak-26", "streak-52", "early-bird", "monthly-challenge", "core-mission", "contributor", "summer-survivor"]);
  });

  it("queues the unseen new badges, oldest first, and nothing once seen", () => {
    const queue = unseenQueue([earned("streak-4", "2026-12-20", { seen: false }), earned("first-post", "2026-12-08", { seen: false }), earned("early-bird", "2026-12-09"), badge("streak-8")]);
    expect(queue.map((b) => b.id)).toEqual(["first-post", "streak-4"]);
    expect(unseenQueue([earned("early-bird", "2026-12-09")])).toEqual([]);
    expect(unseenQueue([badge("streak-8", { seen: false })])).toEqual([]);
  });

  it("writes the earned date out in full", () => {
    expect(earnedDate("2026-12-07")).toBe("7 December 2026");
  });
});
