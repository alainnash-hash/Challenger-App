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
    expect(home.bonusMissions).toEqual([]);
    expect(homeDashboardSchema.safeParse(home).success).toBe(true);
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
