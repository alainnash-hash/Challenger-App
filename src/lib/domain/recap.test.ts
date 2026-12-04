import { describe, expect, it } from "vitest";
import { addDays } from "./attendance";
import { weeklyRecap, type RecapInput } from "./recap";

// Monday 7 Dec 2026: last week is Mon 30 Nov to Sun 6 Dec.
const today = "2026-12-07";
const rules = { pointsStartDate: "2026-12-01", checkin: 10, recovery: 15 };
const base: RecapInput = { today, timeZone: "Australia/Melbourne", target: 3, days: [], rules, ledger: [], missionDays: null };
const gym = (local_date: string) => ({ local_date, kinds: ["gym"] });
// n visit days in the week starting on `monday` (the first n days of it).
const week = (monday: string, n: number) => Array.from({ length: n }, (_, index) => gym(addDays(monday, index)));
// Weeks counted back from last week (0 = last week), as their Mondays.
const monday = (back: number) => addDays("2026-11-30", -7 * back);
const visitsByWeek = (counts: number[]) => counts.flatMap((n, back) => week(monday(back), n));

describe("last week's recap", () => {
  it("is nothing while the member has no visits before this week", () => {
    expect(weeklyRecap(base)).toBeNull();
    // A visit today belongs to this week, not last.
    expect(weeklyRecap({ ...base, days: [gym("2026-12-07")] })).toBeNull();
  });

  it("handles a week with no visits as a gentle fresh start, keeping earlier history", () => {
    const recap = weeklyRecap({ ...base, days: week(monday(1), 3) });
    expect(recap).toMatchObject({ weekStart: "2026-11-30", visits: 0, streak: 0, points: 0, highlight: { kind: "fresh" } });
    expect(recap?.days).toEqual(Array(7).fill(false));
  });

  it("marks the days with a visit and says when the core target was met", () => {
    const recap = weeklyRecap({ ...base, days: [gym("2026-11-30"), gym("2026-12-02"), gym("2026-12-05")] });
    expect(recap).toMatchObject({ visits: 3, target: 3, streak: 1, highlight: { kind: "target_met" } });
    expect(recap?.days).toEqual([true, false, true, false, false, true, false]);
  });

  it("doesn't count a revoked day or a day outside last week", () => {
    const recap = weeklyRecap({ ...base, days: [
      gym("2026-12-01"), { local_date: "2026-12-02", kinds: [] }, gym("2026-11-29"), gym("2026-12-07"),
    ] });
    expect(recap?.visits).toBe(1);
    expect(recap?.highlight).toEqual({ kind: "showed_up" });
  });

  it("counts every kind of day as a visit, physio included (the member's own screen)", () => {
    const recap = weeklyRecap({ ...base, days: [{ local_date: "2026-12-01", kinds: ["physio"] }, { local_date: "2026-12-02", kinds: ["coaching"] }] });
    expect(recap?.visits).toBe(2);
  });

  it("sums visit points with the day rule and adds mission, share and workout ledger rows", () => {
    const recap = weeklyRecap({
      ...base,
      // 30 Nov is before points started (0), 1 Dec is 10, 2 Dec with recovery is 25.
      days: [gym("2026-11-30"), gym("2026-12-01"), { local_date: "2026-12-02", kinds: ["gym", "recovery"] }],
      ledger: [
        { amount: 40, source_type: "season_mission", created_at: "2026-12-03T00:00:00Z" },
        { amount: 10, source_type: "story_share", created_at: "2026-12-04T03:00:00Z" },
        { amount: 20, source_type: "workout", created_at: "2026-12-05T03:00:00Z" },
        // Visit points are already counted from the days: never twice.
        { amount: 10, source_type: "attendance_day", created_at: "2026-12-01T03:00:00Z" },
      ],
    });
    expect(recap?.points).toBe(10 + 25 + 40 + 10 + 20);
  });

  it("uses the gym's local week for ledger rows, not UTC", () => {
    // Melbourne is UTC+11 in December: 23:30 on Sunday 6 Dec is still last week,
    // 00:30 on Monday 7 Dec (13:30 UTC on the 6th) is this week.
    const recap = weeklyRecap({
      ...base, days: [gym("2026-12-01")],
      ledger: [
        { amount: 40, source_type: "season_mission", created_at: "2026-12-06T12:30:00Z" },
        { amount: 100, source_type: "season_mission", created_at: "2026-12-06T13:30:00Z" },
        { amount: 7, source_type: "season_mission", created_at: "2026-11-29T12:30:00Z" },
        { amount: 7, source_type: "season_mission", created_at: "2026-11-29T13:30:00Z" },
      ],
    });
    // 29 Nov 23:30 Melbourne is the week before; 30 Nov 00:30 Melbourne is last week.
    expect(recap?.points).toBe(10 + 40 + 7);
  });

  it("earns no visit points before the points start date, only what the ledger holds", () => {
    const early = { ...base, rules: { ...rules, pointsStartDate: null }, days: [gym("2026-12-01")] };
    expect(weeklyRecap(early)?.points).toBe(0);
  });

  it("counts Survivor missions done last week, and leaves them out when not in Survivor", () => {
    const missionDays = ["2026-11-29", "2026-12-02", "2026-12-06", "2026-12-07"];
    expect(weeklyRecap({ ...base, days: [gym("2026-12-01")], missionDays })?.missionsDone).toBe(2);
    expect(weeklyRecap({ ...base, days: [gym("2026-12-01")], missionDays: [] })?.missionsDone).toBe(0);
    expect(weeklyRecap({ ...base, days: [gym("2026-12-01")] })).not.toHaveProperty("missionsDone");
  });

  it("works the pre-season week (4 to 6 Dec) on its own: visits, points and missions all count", () => {
    const recap = weeklyRecap({
      ...base,
      days: [gym("2026-12-01"), gym("2026-12-04"), gym("2026-12-05"), gym("2026-12-06")],
      ledger: [{ amount: 40, source_type: "season_mission", created_at: "2026-12-05T02:00:00Z" }],
      missionDays: ["2026-12-05"],
    });
    expect(recap).toMatchObject({ visits: 4, points: 40 + 40, missionsDone: 1 });
  });

  it("counts a streak back from last week, never counting this week", () => {
    const days = [...visitsByWeek([3, 3, 4, 1, 3]), gym("2026-12-07"), gym("2026-12-08"), gym("2026-12-09")];
    expect(weeklyRecap({ ...base, days })?.streak).toBe(3);
    expect(weeklyRecap({ ...base, days: visitsByWeek([2, 3, 3]) })?.streak).toBe(0);
  });

  describe("the one positive line", () => {
    it("celebrates a new personal best", () => {
      // 4 visits beats 3, 2, 3 and 1 before it.
      const recap = weeklyRecap({ ...base, days: visitsByWeek([4, 3, 2, 3, 1]) });
      expect(recap?.highlight).toEqual({ kind: "personal_best" });
    });

    it("doesn't call it a best on a tie, or with too little history", () => {
      expect(weeklyRecap({ ...base, days: visitsByWeek([3, 3, 2, 1]) })?.highlight).not.toEqual({ kind: "personal_best" });
      // Two earlier weeks is too few to mean anything.
      expect(weeklyRecap({ ...base, days: visitsByWeek([4, 2, 1]) })?.highlight).toEqual({ kind: "target_met" });
      expect(weeklyRecap({ ...base, days: visitsByWeek([2, 1, 1]) })?.highlight).toEqual({ kind: "showed_up" });
    });

    it("says best week since a date when it beats at least the last four weeks", () => {
      // 2 visits last week; the week of 26 Oct had 5 and weeks 1..4 had at most 1.
      const recap = weeklyRecap({ ...base, days: visitsByWeek([2, 1, 1, 0, 1, 5]) });
      expect(recap?.highlight).toEqual({ kind: "best_since", since: "2026-10-26" });
    });

    it("skips best-since when the better week was too recent", () => {
      const recap = weeklyRecap({ ...base, days: visitsByWeek([2, 1, 0, 5, 0, 1]) });
      expect(recap?.highlight).not.toMatchObject({ kind: "best_since" });
    });

    it("says weeks in a row for a streak of two or more, and prefers a long one to a best-since", () => {
      expect(weeklyRecap({ ...base, days: visitsByWeek([3, 3, 0, 3]) })?.highlight).toEqual({ kind: "streak", weeks: 2 });
      // A streak of four beats a best-since, though a week of 7 visits sits further back...
      const long = weeklyRecap({ ...base, days: visitsByWeek([3, 3, 3, 3, 0, 7]) });
      expect(long?.highlight).toEqual({ kind: "streak", weeks: 4 });
      // ...but a streak of three doesn't.
      const short = weeklyRecap({ ...base, days: visitsByWeek([3, 3, 3, 0, 7]) });
      expect(short?.highlight).toEqual({ kind: "best_since", since: "2026-11-02" });
    });

    it("falls back to the target met, then to showing up, then to a fresh start", () => {
      expect(weeklyRecap({ ...base, days: visitsByWeek([3]) })?.highlight).toEqual({ kind: "target_met" });
      expect(weeklyRecap({ ...base, days: visitsByWeek([1]) })?.highlight).toEqual({ kind: "showed_up" });
      expect(weeklyRecap({ ...base, days: visitsByWeek([0, 1]) })?.highlight).toEqual({ kind: "fresh" });
    });
  });

  it("rejects a target that isn't a positive whole number", () => {
    expect(() => weeklyRecap({ ...base, target: 0 })).toThrow(RangeError);
  });
});
