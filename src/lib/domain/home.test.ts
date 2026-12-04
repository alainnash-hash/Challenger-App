import { describe, expect, it } from "vitest";
import { eligibleHomeMissions, homeDashboardSchema, missionProgressRatio } from "./home";

const fixture = { weeklyStreak: 0, points: 0, core: null };

describe("Home presentation data", () => {
  it("offers no missions while a membership has lapsed", () => {
    const missions = [{ kind: "recovery" as const, points: 10 }];
    expect(eligibleHomeMissions({ entitlements: { current: true, recovery_access: true, included_coaching_per_week: 0 }, bonusMissions: missions })).toHaveLength(1);
    expect(eligibleHomeMissions({ entitlements: { current: false, recovery_access: true, included_coaching_per_week: 0 }, bonusMissions: missions })).toHaveLength(0);
  });
  it("preserves real zero values and defaults missing entitlements to hidden", () => {
    const data = homeDashboardSchema.parse({ ...fixture, bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 20 }] });
    expect(data.points).toBe(0);
    expect(data.weeklyStreak).toBe(0);
    expect(eligibleHomeMissions(data)).toEqual([]);
  });
  it("defaults streak savers to none and keeps what is supplied", () => {
    expect(homeDashboardSchema.parse(fixture)).toMatchObject({ savers: 0, savedLastWeek: false });
    expect(homeDashboardSchema.parse({ ...fixture, savers: 2, savedLastWeek: true })).toMatchObject({ savers: 2, savedLastWeek: true });
  });
  it.each([{ savers: -1 }, { savers: 1.5 }, { savers: 3 }, { savers: "1" }, { savedLastWeek: "yes" }, { savedLastWeek: 1 }])("rejects an invalid streak saver field (%o)", (change) => {
    expect(homeDashboardSchema.safeParse({ ...fixture, ...change }).success).toBe(false);
  });
  it("preserves a negative ledger total instead of inventing a zero balance", () => {
    expect(homeDashboardSchema.parse({ ...fixture, points: -40 }).points).toBe(-40);
  });
  it.each([
    { weeklyStreak: -1 }, { points: NaN }, { points: 1.5 }, { points: Number.MAX_SAFE_INTEGER + 1 },
    { core: { completed: 1, target: 0, days: Array(7).fill(false) } },
    { core: { completed: -1, target: 3, days: Array(7).fill(false) } },
    { core: { completed: 0, target: 3, days: [] } },
    { history: ["invented-status"] }, { email: "fixture-private@example.test" },
    { bonusMissions: [{ kind: "physio", points: 20 }] },
  ])("rejects invalid or unsupported data without adding display defaults", (change) => {
    expect(homeDashboardSchema.safeParse({ ...fixture, ...change }).success).toBe(false);
  });
  it("allows only the missions included in the entitlement snapshot", () => {
    const data = homeDashboardSchema.parse({
      ...fixture, entitlements: { recovery_access: true, included_coaching_per_week: 0 },
      bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 20 }],
    });
    expect(eligibleHomeMissions(data).map((mission) => mission.kind)).toEqual(["recovery"]);
    data.entitlements.recovery_access = false;
    data.entitlements.included_coaching_per_week = 1;
    expect(eligibleHomeMissions(data).map((mission) => mission.kind)).toEqual(["coaching"]);
  });
  it("rejects duplicate mission kinds", () => {
    expect(homeDashboardSchema.safeParse({ ...fixture, bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "recovery", points: 15 }] }).success).toBe(false);
  });
});

describe("check-in ring geometry", () => {
  it.each([[0, 5, 0], [2, 5, 0.4], [5, 5, 1], [7, 5, 1]])("uses the supplied count/target without overfilling (%s/%s)", (completed, target, expected) => {
    expect(missionProgressRatio(completed, target)).toBe(expected);
  });
  it.each([[-1, 3], [1, 0], [1, -1], [1.5, 3], [1, Infinity]])("rejects invalid counts or targets (%s/%s)", (completed, target) => {
    expect(() => missionProgressRatio(completed, target)).toThrow(RangeError);
  });
});
