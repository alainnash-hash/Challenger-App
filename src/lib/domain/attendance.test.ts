import { describe, expect, it } from "vitest";
import { addDays, attendanceWebhookSchema, countsPublicly, localDate, pointsForDay, summariseWeeks, weekStart } from "./attendance";

const event = { event_id: "att:ASSE0001:2026-12-03:3f2a", seq: 1, type: "attendance.day", member: "ASSE0001", date: "2026-12-03", kinds: ["gym"] };

describe("attendance events", () => {
  it("accept the contract's example and an empty set as a revoke", () => {
    expect(attendanceWebhookSchema.safeParse({ events: [event] }).success).toBe(true);
    expect(attendanceWebhookSchema.safeParse({ events: [{ ...event, kinds: [] }] }).success).toBe(true);
  });
  it("accept digit-only member numbers such as older and staff records", () => {
    expect(attendanceWebhookSchema.safeParse({ events: [{ ...event, member: "1126" }] }).success).toBe(true);
  });
  it("refuse unknown kinds, repeats, impossible dates, spaced or overlong numbers and extra fields", () => {
    for (const bad of [{ kinds: ["sauna"] }, { kinds: ["gym", "gym"] }, { date: "2026-02-30" }, { member: "ASSE 0001" }, { member: "X".repeat(33) }, { seq: 0 }, { note: "x" }]) {
      expect(attendanceWebhookSchema.safeParse({ events: [{ ...event, ...bad }] }).success).toBe(false);
    }
    expect(attendanceWebhookSchema.safeParse({ events: [] }).success).toBe(false);
    expect(attendanceWebhookSchema.safeParse({ events: Array(501).fill(event) }).success).toBe(false);
  });
});

describe("points for a day", () => {
  const rules = { pointsStartDate: "2026-12-10", checkin: 10, recovery: 15 };
  it("start from the launch date and add the recovery bonus", () => {
    expect(pointsForDay("2026-12-09", ["gym"], rules)).toBe(0);
    expect(pointsForDay("2026-12-10", ["gym"], rules)).toBe(10);
    expect(pointsForDay("2026-12-11", ["physio"], rules)).toBe(10);
    expect(pointsForDay("2026-12-11", ["gym", "recovery"], rules)).toBe(25);
  });
  it("are nothing for a revoked day or before a launch date is set", () => {
    expect(pointsForDay("2026-12-11", [], rules)).toBe(0);
    expect(pointsForDay("2026-12-11", ["gym"], { ...rules, pointsStartDate: null })).toBe(0);
  });
});

describe("dates in the gym's time zone", () => {
  it("use the local calendar day, across daylight saving", () => {
    // 2026-12-03 14:30 UTC is 01:30 on 4 Dec in Sydney (AEDT, +11).
    expect(localDate(Date.parse("2026-12-03T14:30:00Z"), "Australia/Sydney")).toBe("2026-12-04");
    // 2026-06-03 14:30 UTC is 00:30 on 4 Jun (AEST, +10).
    expect(localDate(Date.parse("2026-06-03T14:30:00Z"), "Australia/Sydney")).toBe("2026-06-04");
  });
  it("start weeks on Monday", () => {
    expect(weekStart("2026-12-03")).toBe("2026-11-30");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("weekly streaks", () => {
  const today = "2026-12-03"; // Thursday; this week started Monday 30 Nov
  const week = (monday: string, count: number) => Array.from({ length: count }, (_, i) => addDays(monday, i));
  it("count finished weeks that met the target, and the current week once met", () => {
    const days = [...week("2026-11-16", 3), ...week("2026-11-23", 3), ...week("2026-11-30", 2)];
    const summary = summariseWeeks(days, today, 3);
    expect(summary.weeklyStreak).toBe(2);
    expect(summary.current).toEqual({ completed: 2, target: 3, days: [true, true, false, false, false, false, false] });
    expect(summariseWeeks([...days, "2026-12-03"], today, 3).weeklyStreak).toBe(3);
  });
  it("never break the streak for the unfinished week, but a missed finished week resets it", () => {
    expect(summariseWeeks(week("2026-11-23", 3), today, 3).weeklyStreak).toBe(1);
    expect(summariseWeeks([...week("2026-11-09", 3), ...week("2026-11-23", 1)], today, 3).weeklyStreak).toBe(0);
  });
  it("show history only from the member's first week, oldest first", () => {
    const summary = summariseWeeks([...week("2026-11-09", 3), ...week("2026-11-23", 1)], today, 3);
    expect(summary.history).toEqual(["completed", "missed", "missed"]);
    expect(summariseWeeks([], today, 3).history).toEqual([]);
    expect(summariseWeeks(week("2025-01-06", 3), today, 3).history).toHaveLength(8);
  });
  it("ignore days after today and count a day once", () => {
    expect(summariseWeeks(["2026-12-04", "2026-12-01", "2026-12-01"], today, 3).current.completed).toBe(1);
  });
});

// Streak savers (Nash's defaults, 2026-12-05): one saver is earned by every 4th consecutive met week of a streak, at most 2 are banked; a finished
// week that misses the core target uses one automatically ("protected": the streak carries on, nothing added). A holiday week is protected, earns
// nothing and uses nothing. The current, unfinished week never uses or earns one. Derived from history each time: nothing is stored.
describe("streak savers", () => {
  const today = "2026-12-03"; // Thursday; this week started Monday 30 Nov. The last finished week started 23 Nov.
  const mondays = (first: string, count: number) => Array.from({ length: count }, (_, i) => addDays(first, 7 * i));
  // Three visits (the target) on each of these weeks.
  const met = (starts: string[]) => starts.flatMap((monday) => [0, 1, 2].map((i) => addDays(monday, i)));
  const sum = (attended: string[], holidays: string[] = []) => summariseWeeks(attended, today, 3, 8, holidays);

  it("earn one saver on the 4th consecutive met week", () => {
    const s = sum(met(mondays("2026-11-02", 4)));
    expect(s.savers).toBe(1);
    expect(s.weeklyStreak).toBe(4);
    expect(sum(met(mondays("2026-11-09", 3))).savers).toBe(0);
  });
  it("earn another on the 8th and never bank more than 2", () => {
    expect(sum(met(mondays("2026-10-05", 8))).savers).toBe(2);
    const twelve = sum(met(mondays("2026-09-07", 12)));
    expect(twelve.savers).toBe(2);
    expect(twelve.weeklyStreak).toBe(12);
  });
  it("use a banked saver on a missed finished week: protected, the streak carries on without counting it", () => {
    // 4 met (a saver earned), 1 met more, then last week (23 Nov) has no visits.
    const missedLast = sum(met(mondays("2026-10-19", 5)));
    expect(missedLast.history.at(-1)).toBe("protected");
    expect(missedLast.savedLastWeek).toBe(true);
    expect(missedLast.savers).toBe(0);
    expect(missedLast.weeklyStreak).toBe(5);
  });
  it("say savedLastWeek only when LAST week used a saver", () => {
    const early = sum(met(["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]));
    expect(early.savedLastWeek).toBe(false);
    // the saver was used 3 weeks ago, last week was met
    const older = sum(met(["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-16", "2026-11-23"]));
    expect(older.history.slice(-3)).toEqual(["protected", "completed", "completed"]);
    expect(older.savedLastWeek).toBe(false);
  });
  it("keep a streak alive through a saver, then add to it again", () => {
    const s = sum(met(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-09", "2026-11-16", "2026-11-23"]));
    expect(s.history).toEqual(["completed", "completed", "completed", "completed", "protected", "completed", "completed", "completed"]);
    expect(s.weeklyStreak).toBe(7);
    expect(s.savers).toBe(0);
  });
  it("break the streak on the second of two missed weeks in a row when only one saver is banked", () => {
    const s = sum(met(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-16", "2026-11-23"]));
    expect(s.history).toEqual(["completed", "completed", "completed", "completed", "protected", "missed", "completed", "completed"]);
    expect(s.weeklyStreak).toBe(2);
    expect(s.savers).toBe(0);
  });
  it("earn nothing from a run that was broken: the count starts again after a miss", () => {
    const s = sum(met(["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-09", "2026-11-16", "2026-11-23"]));
    expect(s.history.at(-4)).toBe("missed");
    expect(s.weeklyStreak).toBe(3);
    expect(s.savers).toBe(0);
  });
  it("never spend or earn a saver on the current, unfinished week", () => {
    // 4 finished met weeks bank one; this week has no visits yet: it is not spent, and nothing is protected.
    const s = sum(met(mondays("2026-11-02", 4)));
    expect(s.savers).toBe(1);
    expect(s.history.includes("protected")).toBe(false);
    expect(s.current.completed).toBe(0);
    // meeting the target this week does not earn the saver until the week is finished
    const fifth = sum(met(["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]));
    expect(fifth.weeklyStreak).toBe(4);
    expect(fifth.savers).toBe(0);
  });
  it("protect a holiday week without using or earning a saver", () => {
    // 4 met weeks bank one; two holiday weeks follow, then a met week: the saver is still banked, the streak went on.
    const s = sum(met(["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-23"]), ["2026-11-09", "2026-11-16"]);
    expect(s.history.slice(-4)).toEqual(["completed", "protected", "protected", "completed"]);
    expect(s.savers).toBe(1);
    expect(s.weeklyStreak).toBe(5);
    expect(s.savedLastWeek).toBe(false);
  });
  it("not let a holiday week be the 4th week that earns a saver", () => {
    const s = sum(met(["2026-11-02", "2026-11-09", "2026-11-16"]), ["2026-11-23"]);
    expect(s.history.at(-1)).toBe("protected");
    expect(s.weeklyStreak).toBe(3);
    expect(s.savers).toBe(0);
    expect(s.savedLastWeek).toBe(false);
  });
  it("read a holiday week from any date inside it", () => {
    const s = sum(met(["2026-11-02", "2026-11-09", "2026-11-16"]), ["2026-11-26"]);
    expect(s.history.at(-1)).toBe("protected");
    expect(s.weeklyStreak).toBe(3);
  });
  it("treat a holiday week as protected even when the member trained in it (nothing is earned or counted)", () => {
    const s = sum(met(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]), ["2026-11-23"]);
    expect(s.history.at(-1)).toBe("protected");
    expect(s.weeklyStreak).toBe(3);
    expect(s.savers).toBe(0);
  });
  it("not protect weeks before the member's first visit, and give a member with no visits nothing", () => {
    expect(sum([]).savers).toBe(0);
    expect(sum([]).savedLastWeek).toBe(false);
    expect(sum(met(["2026-11-23"]), ["2026-10-05"]).history).toEqual(["completed"]);
  });
  it("is the same every time it is worked out (nothing is stored, so a saver cannot be spent twice)", () => {
    const attended = met(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-09"]);
    expect(sum(attended)).toEqual(sum([...attended].reverse()));
    expect(sum(attended)).toEqual(sum(attended));
  });
  it("leave the existing streak numbers alone when nobody has a saver to spend", () => {
    expect(sum(met(["2026-11-16", "2026-11-23"])).weeklyStreak).toBe(2);
    expect(sum([...met(["2026-11-09"]), "2026-11-23"]).weeklyStreak).toBe(0);
  });
});

describe("shared numbers", () => {
  it("leave out days that were only physio and/or coaching", () => {
    expect(countsPublicly(["physio"])).toBe(false);
    expect(countsPublicly(["coaching"])).toBe(false);
    expect(countsPublicly(["physio", "coaching"])).toBe(false);
    expect(countsPublicly([])).toBe(false);
  });
  it("count days with a gym, recovery or logged visit, whatever else happened", () => {
    expect(countsPublicly(["gym", "physio"])).toBe(true);
    expect(countsPublicly(["recovery"])).toBe(true);
    expect(countsPublicly(["logged", "coaching"])).toBe(true);
  });
});
