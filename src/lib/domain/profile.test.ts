import { describe, expect, it } from "vitest";
import { addMonths, joinLabels, monthGrid, monthLabel, monthOf, profileFromRows, PROFILE_WEEKS, ringNote, shortDate, trainedInMonth } from "./profile";

const settings = { timezone: "Australia/Sydney", core_checkins_per_week: 3 };
// 1pm in Sydney (UTC+11 in summer) on a date.
const noon = (date: string) => Date.parse(`${date}T02:00:00Z`);
const day = (local_date: string, kinds: string[] = ["gym"]) => ({ local_date, kinds });
const plusDays = (date: string, count: number) => new Date(Date.parse(`${date}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

describe("a new member", () => {
  it("has an empty week, no history, no streak and nothing to plot", () => {
    const data = profileFromRows({ days: [], away: [], settings, now: noon("2026-12-10") });
    expect(data.week).toEqual({ start: "2026-12-07", sessions: 0, target: 3, holiday: false });
    expect(data.streak).toBe(0);
    expect(data.weeks).toHaveLength(PROFILE_WEEKS);
    expect(data.weeks.slice(0, -1).every((week) => week.bar === "before" && week.sessions === 0)).toBe(true);
    expect(data.weeks.at(-1)).toEqual({ start: "2026-12-07", sessions: 0, bar: "current" });
    expect(data.log.map((entry) => entry.level)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(data.log.every((entry) => entry.labels.length === 0)).toBe(true);
    expect(data.trained).toEqual([]);
    expect(data.firstDate).toBeNull();
  });
});

describe("this week and the weeks before", () => {
  // First week 2 Nov: met, then missed, a holiday, met, met; this week 2 of 3 so far.
  const days = [
    day("2026-11-02"), day("2026-11-03"), day("2026-11-04"),
    day("2026-11-09"),
    day("2026-11-23"), day("2026-11-24"), day("2026-11-25"),
    day("2026-11-30"), day("2026-12-01"), day("2026-12-02"),
    day("2026-12-07"), day("2026-12-09"),
  ];
  const data = profileFromRows({ days, away: [], settings, holidayWeeks: ["2026-11-18"], now: noon("2026-12-10") });

  it("counts this week's check-in days against the target", () => {
    expect(data.week).toEqual({ start: "2026-12-07", sessions: 2, target: 3, holiday: false });
    expect(ringNote(data.week)).toBe("1 to go");
  });
  it("draws twelve bars, oldest first, ending with this week", () => {
    expect(data.weeks.map((week) => week.start)).toEqual([
      "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26",
      "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07",
    ]);
    expect(data.weeks.map((week) => week.bar)).toEqual([
      "before", "before", "before", "before", "before", "before",
      "completed", "missed", "holiday", "completed", "completed", "current",
    ]);
    expect(data.weeks[6]).toEqual({ start: "2026-11-02", sessions: 3, bar: "completed" });
    expect(data.weeks[7]).toEqual({ start: "2026-11-09", sessions: 1, bar: "missed" });
    expect(data.weeks[8]).toEqual({ start: "2026-11-16", sessions: 0, bar: "holiday" });
    expect(data.firstDate).toBe("2026-11-02");
  });
  it("keeps the streak the way Home does: the holiday week neither adds nor breaks it", () => {
    expect(data.streak).toBe(2);
  });
  it("shows a holiday week as holiday even once it is this week", () => {
    const holiday = profileFromRows({ days, away: [], settings, holidayWeeks: ["2026-12-09"], now: noon("2026-12-10") });
    expect(holiday.week.holiday).toBe(true);
    expect(holiday.weeks.at(-1)?.bar).toBe("holiday");
    expect(ringNote(holiday.week)).toBe("Holiday week: your streak is safe");
  });
  it("marks a missed week a streak saver covered as a saver, not a holiday", () => {
    const four = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"].flatMap((start) => [0, 1, 2].map((offset) => day(plusDays(start, offset))));
    const covered = profileFromRows({ days: four, away: [], settings, now: noon("2026-11-12") });
    expect(covered.weeks.slice(-3).map((week) => week.bar)).toEqual(["completed", "saver", "current"]);
  });
  it("a current week that has met the target is drawn as met", () => {
    const met = profileFromRows({ days: [day("2026-12-07"), day("2026-12-08"), day("2026-12-09")], away: [], settings, now: noon("2026-12-10") });
    expect(met.weeks.at(-1)?.bar).toBe("completed");
    expect(ringNote(met.week)).toBe("Target met");
  });
  it("says when the target is beaten", () => {
    expect(ringNote({ start: "2026-12-07", sessions: 5, target: 3, holiday: false })).toBe("Target met, with extra");
  });
});

describe("a week across the new year, in the gym's time zone", () => {
  // 14:30 UTC on 31 Dec is already 1 Jan in Sydney.
  const now = Date.parse("2026-12-31T14:30:00Z");
  const data = profileFromRows({ days: [day("2026-12-28"), day("2026-12-30"), day("2027-01-01")], away: [], settings, now });
  it("takes today from the gym, not UTC", () => {
    expect(data.today).toBe("2027-01-01");
    expect(data.week.start).toBe("2026-12-28");
  });
  it("runs Monday to Sunday over the year edge", () => {
    expect(data.log.map((entry) => entry.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(data.log.map((entry) => entry.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(data.log.map((entry) => entry.today)).toEqual([false, false, false, false, true, false, false]);
    expect(data.log.map((entry) => entry.future)).toEqual([false, false, false, false, false, true, true]);
    expect(data.week.sessions).toBe(3);
  });
  it("goes back eleven weeks over the edge", () => {
    expect(data.weeks).toHaveLength(12);
    expect(data.weeks[0]?.start).toBe("2026-10-12");
    expect(data.weeks.at(-1)?.start).toBe("2026-12-28");
  });
  it("counts a streak that crosses the year", () => {
    const run = ["2026-12-14", "2026-12-21", "2026-12-28"].flatMap((start) => [0, 1, 2].map((offset) => day(plusDays(start, offset))));
    const crossing = profileFromRows({ days: run, away: [], settings, now: Date.parse("2027-01-01T02:00:00Z") });
    expect(crossing.streak).toBe(3);
    expect(crossing.weeks.slice(-3).map((week) => week.bar)).toEqual(["completed", "completed", "completed"]);
  });
});

describe("a week across a month edge", () => {
  it("starts on the Monday in the previous month", () => {
    const data = profileFromRows({ days: [day("2026-11-30")], away: [], settings, now: noon("2026-12-02") });
    expect(data.week.start).toBe("2026-11-30");
    expect(data.log[0]?.labels).toEqual(["Gym"]);
  });
});

describe("the training log", () => {
  const data = profileFromRows({
    days: [
      day("2026-12-07", ["gym"]),
      day("2026-12-08", ["gym", "recovery"]),
      day("2026-12-09", ["gym", "recovery", "coaching"]),
      day("2026-12-10", ["physio"]),
      day("2026-12-11", ["logged"]),
      day("2026-12-12", []),
    ],
    away: [{ local_date: "2026-12-07" }, { local_date: "2026-12-13" }],
    settings, now: noon("2026-12-13"),
  });
  it("sizes each bubble by how much the day held", () => {
    expect(data.log.map((entry) => entry.level)).toEqual([2, 2, 3, 1, 1, 0, 1]);
  });
  it("uses neutral words only, never physio or coaching", () => {
    const all = data.log.flatMap((entry) => entry.labels);
    expect(new Set(all)).toEqual(new Set(["Gym", "Recovery", "Session", "Logged workout", "Away workout"]));
    expect(all.join(" ")).not.toMatch(/physio|coach/i);
    expect(data.log[3]?.labels).toEqual(["Session"]);
    expect(data.log[2]?.labels).toEqual(["Gym", "Recovery", "Session"]);
    expect(data.log[0]?.labels).toEqual(["Gym", "Away workout"]);
  });
  it("counts away workouts in the log and towards the week (Nash: count them), one per day", () => {
    expect(data.log[6]?.labels).toEqual(["Away workout"]);
    expect(data.week.sessions).toBe(6);
    const awayOnly = profileFromRows({ days: [], away: [{ local_date: "2026-12-08" }], settings, now: noon("2026-12-10") });
    expect(awayOnly.week.sessions).toBe(1);
    expect(awayOnly.trained).toEqual(["2026-12-08"]);
  });
  it("ignores revoked days, unknown kinds, bad dates and days that haven't happened", () => {
    const odd = profileFromRows({
      days: [day("2026-12-08", []), day("2026-12-09", ["nonsense"]), day("not-a-date"), day("2026-12-20"), day("2026-12-07", ["gym", "gym-extra"])],
      away: [{ local_date: "2026-12-30" }], settings, now: noon("2026-12-10"),
    });
    expect(odd.trained).toEqual(["2026-12-07"]);
    expect(odd.week.sessions).toBe(1);
  });
});

describe("the streak calendar", () => {
  it("steps between months over a year edge", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-01", -13)).toBe("2024-12");
    expect(addMonths("2026-06", 0)).toBe("2026-06");
    expect(monthOf("2026-12-31")).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
  });
  it("lays a month out Monday first, with neighbouring days filling the rows", () => {
    const rows = monthGrid("2026-12", new Set(["2026-12-02", "2026-11-30", "2026-12-31"]), "2026-12-10", new Set(["2026-12-07"]));
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.length === 7)).toBe(true);
    expect(rows[0]?.[0]).toMatchObject({ date: "2026-11-30", day: 30, inMonth: false, trained: true });
    expect(rows[0]?.[2]).toMatchObject({ date: "2026-12-02", inMonth: true, trained: true, today: false });
    expect(rows[1]?.every((cell) => cell.holiday)).toBe(true);
    expect(rows[0]?.some((cell) => cell.holiday)).toBe(false);
    expect(rows[1]?.[3]).toMatchObject({ date: "2026-12-10", today: true, future: false });
    expect(rows[1]?.[4]).toMatchObject({ date: "2026-12-11", future: true });
    expect(rows[4]?.[3]).toMatchObject({ date: "2026-12-31", trained: true });
    expect(rows[4]?.[4]).toMatchObject({ date: "2027-01-01", inMonth: false });
  });
  it("fits a month that starts on a Monday and ends on a Sunday in four rows", () => {
    expect(monthGrid("2027-02", new Set(), "2027-02-10")).toHaveLength(4);
  });
  it("needs six rows when a long month starts late in the week", () => {
    expect(monthGrid("2026-08", new Set(), "2026-08-10")).toHaveLength(6);
  });
  it("knows a leap February", () => {
    const rows = monthGrid("2028-02", new Set(), "2028-02-10");
    expect(rows.flat().filter((cell) => cell.inMonth)).toHaveLength(29);
  });
  it("counts the dots in a month", () => {
    expect(trainedInMonth("2026-12", new Set(["2026-11-30", "2026-12-01", "2026-12-02"]))).toBe(2);
  });
});

describe("words", () => {
  it("joins labels the way people say them", () => {
    expect(joinLabels([])).toBe("");
    expect(joinLabels(["Gym"])).toBe("Gym");
    expect(joinLabels(["Gym", "Recovery"])).toBe("Gym and Recovery");
    expect(joinLabels(["Gym", "Recovery", "Session"])).toBe("Gym, Recovery and Session");
  });
  it("writes a short en-AU date", () => {
    expect(shortDate("2026-12-07")).toBe("7 Dec");
  });
});
