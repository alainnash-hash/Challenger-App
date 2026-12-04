import { describe, expect, it } from "vitest";
import { seasonWeeks, standingRows, weekOf, weeksToAward, type LeaderboardSeason } from "./leaderboard";

// The real season's dates; synthetic id.
const season: LeaderboardSeason = { id: "s1", name: "Summer Survivor", opens_on: "2026-12-04", starts_on: "2026-12-07", ends_on: "2027-01-25", target_sessions: 21, bonus_points: [100, 60, 30] };

describe("season weeks", () => {
  it("has the pre-season, then 7 weeks; the final Monday belongs to week 7", () => {
    const weeks = seasonWeeks(season);
    expect(weeks).toHaveLength(8);
    expect(weeks[0]).toEqual({ start: "2026-12-04", end: "2026-12-06", preseason: true });
    expect(weeks[1]).toEqual({ start: "2026-12-07", end: "2026-12-13", preseason: false });
    expect(weeks.at(-1)).toEqual({ start: "2027-01-18", end: "2027-01-25", preseason: false });
  });
  it("finds the week holding a day", () => {
    expect(weekOf(season, "2026-12-05")?.preseason).toBe(true);
    expect(weekOf(season, "2026-12-13")?.start).toBe("2026-12-07");
    expect(weekOf(season, "2027-01-25")?.start).toBe("2027-01-18");
    expect(weekOf(season, "2027-01-26")).toBeNull();
  });
  it("awards only finished weeks, never the pre-season", () => {
    expect(weeksToAward(season, "2026-12-06")).toEqual([]);
    expect(weeksToAward(season, "2026-12-13")).toEqual([]);
    // Monday 14 Dec: week 1 is finished.
    expect(weeksToAward(season, "2026-12-14")).toEqual(["2026-12-07"]);
    expect(weeksToAward(season, "2027-01-26")).toHaveLength(7);
  });
  it("a season with no pre-season starts at week 1", () => {
    expect(seasonWeeks({ ...season, opens_on: null })[0]!.preseason).toBe(false);
  });
});

describe("standing rows", () => {
  it("member numbers only, no names, and skips rows without a number", () => {
    const rows = standingRows([
      { rank: 1, prize_rank: 1, member_number: "1126", sessions: 4, opted_in: false },
      { rank: 2, prize_rank: null, member_number: null, sessions: 0, opted_in: true },
    ]);
    expect(rows).toEqual([{ rank: 1, prizeRank: 1, memberNumber: "1126", publicSessions: 4, optedIn: false }]);
  });
});
