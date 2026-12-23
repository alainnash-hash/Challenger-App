import { describe, expect, it } from "vitest";
import { homeDashboardSchema } from "@/lib/domain/home";
import { homeFromRows } from "./progress";

// Thursday 3 Dec 2026, 10am in Sydney.
const now = Date.parse("2026-12-02T23:00:00Z");
const settings = { timezone: "Australia/Sydney", core_checkins_per_week: 3 };
const member = { first_name: "Sam", nickname: null, entitlements: { recovery_access: true, included_coaching_per_week: 1, plan_kind: "membership" } };
const days = [
  { local_date: "2026-12-01", kinds: ["gym"] },
  { local_date: "2026-11-30", kinds: ["gym", "recovery"] },
  { local_date: "2026-11-27", kinds: ["physio"] },
  { local_date: "2026-11-25", kinds: ["gym"] },
  { local_date: "2026-11-24", kinds: [] }, // revoked: doesn't count
  { local_date: "2026-11-23", kinds: ["logged"] },
];

describe("a linked member's Home data", () => {
  it("builds the streak, this week's days and points from their own rows", () => {
    const home = homeFromRows({ member, settings, days, balance: 135, now });
    expect(home).toMatchObject({ displayName: "Sam", weeklyStreak: 1, points: 135, history: ["completed"] });
    expect(home.core).toEqual({ completed: 2, target: 3, days: [true, true, false, false, false, false, false] });
    expect(home.entitlements).toEqual({ current: true, recovery_access: true, included_coaching_per_week: 1 });
    // The three bonus missions are always listed (migration 20261206010000): recovery done Monday this week,
    // no coaching, and no check-up this month (the last was 27 Nov).
    expect(home.bonusMissions).toEqual([
      { kind: "recovery", points: 15, doneOn: "2026-11-30", daysThisWeek: 1 },
      { kind: "coaching", points: 100 },
      { kind: "checkup", points: 50, lastOn: "2026-11-27" },
    ]);
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
  });
  // QA, 11 Dec: staff can't log the recovery room and never compete, so the "+15 Try the recovery room" card isn't theirs.
  it("leaves the recovery room bonus out for staff (coach), and keeps the other two", () => {
    const home = homeFromRows({ member, settings, days, balance: 135, now, coach: true });
    expect(home.bonusMissions.map((mission) => mission.kind)).toEqual(["coaching", "checkup"]);
    expect(homeFromRows({ member, settings, days, balance: 135, now, coach: false }).bonusMissions.map((mission) => mission.kind))
      .toEqual(["recovery", "coaching", "checkup"]);
  });
  it("gives a member with no saver to spend none, and says nothing was saved", () => {
    const home = homeFromRows({ member, settings, days, balance: 0, now });
    expect(home).toMatchObject({ savers: 0, savedLastWeek: false });
  });
  it("earns a saver from four met weeks and tells Home when one covered last week", () => {
    // 3 visits a week for 19 Oct to 16 Nov (5 weeks: a saver banked on 9 Nov), nothing in the week of 23 Nov.
    const weekDays = (monday: string) => [0, 1, 2].map((i) => ({ local_date: new Date(Date.parse(`${monday}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), kinds: ["gym"] }));
    const long = ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"].flatMap(weekDays);
    const home = homeFromRows({ member, settings, days: long, balance: 0, now });
    expect(home.history.at(-1)).toBe("protected");
    expect(home).toMatchObject({ weeklyStreak: 5, savers: 0, savedLastWeek: true });
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
  });
  it("protects the member's holiday weeks (any season, from holiday_weeks) so they never break the streak", () => {
    const weekDays = (monday: string) => [0, 1, 2].map((i) => ({ local_date: new Date(Date.parse(`${monday}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), kinds: ["gym"] }));
    const attended = ["2026-11-02", "2026-11-09", "2026-11-16"].flatMap(weekDays);
    const without = homeFromRows({ member, settings, days: attended, balance: 0, now });
    expect(without.history.at(-1)).toBe("missed");
    expect(without.weeklyStreak).toBe(0);
    const withHoliday = homeFromRows({ member, settings, days: attended, balance: 0, now, holidayWeeks: ["2026-11-23"] });
    expect(withHoliday.history.at(-1)).toBe("protected");
    expect(withHoliday).toMatchObject({ weeklyStreak: 3, savers: 0, savedLastWeek: false });
  });
  it("passes Home's checks with the live points start date set", () => {
    // Production has points_start_date; a broken date check showed every linked
    // member "We couldn't load your progress".
    const home = homeFromRows({ member, settings: { ...settings, points_start_date: "2026-12-01" }, days, balance: 10, now });
    expect(home.pointsFrom).toBe("2026-12-01");
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
  });
  it("puts Summer Survivor on Home when a season exists, counting the member's own days", () => {
    const season = {
      season: { id: "s1", name: "Summer Survivor", label: "Summer season", opens_on: null, starts_on: "2026-11-30", ends_on: "2027-01-25", target_sessions: 12, reward_text: null, away_per_week: 3, holiday_weeks_max: 2, mission_points: 40, share_points: 10 },
      missions: [], joined: false, away: [], completions: [], holidayWeeks: [], shareWeeks: [],
    };
    const home = homeFromRows({ member, settings, days, balance: 0, now, season });
    // 30 Nov, 1 Dec (and the physio day on 27 Nov is before the start).
    expect(home.season).toMatchObject({ name: "Summer Survivor", target: 12, sessions: 2, joined: false, reward: null, running: true });
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
    expect(homeFromRows({ member, settings, days, balance: 0, now }).season).toBeUndefined();
  });
  // Nash, 23 Dec (Reece: "my points went down"): one number everywhere. During the season Home and Rewards show the
  // season total, the same as the Survivor bar; the all-time balance only when no season is running.
  it("shows the season total during the season, and the all-time balance otherwise", () => {
    const season = {
      season: { id: "s1", name: "Summer Survivor", label: "Summer season", opens_on: null, starts_on: "2026-11-30", ends_on: "2027-01-25", target_sessions: 12, reward_text: null, away_per_week: 3, holiday_weeks_max: 2, mission_points: 40, share_points: 10 },
      missions: [], joined: false, away: [], completions: [], holidayWeeks: [], shareWeeks: [], points: 685,
    };
    const inSeason = homeFromRows({ member, settings, days, balance: 825, now, season });
    expect(inSeason).toMatchObject({ points: 685, pointsScope: "season" });
    expect(homeDashboardSchema.safeParse(inSeason).success).toBe(true);
    expect(homeFromRows({ member, settings, days, balance: 825, now })).toMatchObject({ points: 825, pointsScope: "all" });
    // An unreadable season total: the balance, labelled as all-time, never a wrong season number.
    expect(homeFromRows({ member, settings, days, balance: 825, now, season: { ...season, points: null } })).toMatchObject({ points: 825, pointsScope: "all" });
  });
  it("reads a lapsed membership from the snapshot", () => {
    const home = homeFromRows({ member: { ...member, entitlements: { ...member.entitlements, current: false } }, settings, days, balance: 0, now });
    expect(home.entitlements.current).toBe(false);
  });
  it("prefers the member's nickname and treats a broken snapshot as nothing included", () => {
    const home = homeFromRows({ member: { ...member, nickname: "Sammy", entitlements: "oops" }, settings, days: [], balance: 0, now });
    expect(home.displayName).toBe("Sammy");
    expect(home.entitlements).toEqual({ current: true, recovery_access: false, included_coaching_per_week: 0 });
    expect(home.weeklyStreak).toBe(0);
  });
});

describe("a linked member's Last week recap", () => {
  const rules = { ...settings, points_start_date: "2026-11-01", points_checkin: 10, points_recovery: 15 };
  const ledger = [
    { amount: 40, source_type: "season_mission", created_at: "2026-11-26T01:00:00Z" },
    // This week, so not last week's.
    { amount: 10, source_type: "story_share", created_at: "2026-12-02T01:00:00Z" },
  ];
  it("recaps 23 to 29 Nov from the member's own days and ledger rows", () => {
    const home = homeFromRows({ member, settings: rules, days, balance: 0, now, ledger });
    // Visits 23, 25 and 27 Nov (24 Nov was revoked); three days at 10 plus the 40-point mission.
    expect(home.recap).toMatchObject({ weekStart: "2026-11-23", visits: 3, target: 3, points: 70, highlight: { kind: "target_met" } });
    expect(home.recap?.days).toEqual([true, false, true, false, true, false, false]);
    expect(home.recap).not.toHaveProperty("missionsDone");
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
  });
  it("counts Survivor missions only for a member who joined Survivor", () => {
    const season = {
      season: { id: "s1", name: "Summer Survivor", label: "Summer season", opens_on: null, starts_on: "2026-11-30", ends_on: "2027-01-25", target_sessions: 21, reward_text: null, away_per_week: 3, holiday_weeks_max: 2, mission_points: 40, share_points: 10 },
      missions: [], joined: true, away: [], completions: [{ mission_id: "m1", completed_on: "2026-11-26" }, { mission_id: "m2", completed_on: "2026-12-01" }],
      holidayWeeks: [], shareWeeks: [],
    };
    expect(homeFromRows({ member, settings: rules, days, balance: 0, now, ledger, season }).recap?.missionsDone).toBe(1);
    expect(homeFromRows({ member, settings: rules, days, balance: 0, now, ledger, season: { ...season, joined: false } }).recap).not.toHaveProperty("missionsDone");
  });
  it("leaves the card out when the ledger or point values couldn't be read, or there are no past visits", () => {
    expect(homeFromRows({ member, settings: rules, days, balance: 0, now }).recap).toBeUndefined();
    expect(homeFromRows({ member, settings: rules, days, balance: 0, now, ledger: null }).recap).toBeUndefined();
    expect(homeFromRows({ member, settings, days, balance: 0, now, ledger }).recap).toBeUndefined();
    expect(homeFromRows({ member, settings: rules, days: [{ local_date: "2026-12-02", kinds: ["gym"] }], balance: 0, now, ledger }).recap).toBeUndefined();
  });
});
