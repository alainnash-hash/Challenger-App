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
