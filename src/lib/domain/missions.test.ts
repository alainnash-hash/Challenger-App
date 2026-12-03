import { describe, expect, it } from "vitest";
import { eligibleHomeMissions } from "./home";
import { missionsDashboardSchema } from "./missions";

describe("Missions display inputs", () => {
  it("accepts check-in progress without requiring a points balance or member name", () => {
    const data = missionsDashboardSchema.parse({ core: { completed: 0, target: 5, days: Array(7).fill(false) } });
    expect(data.core?.completed).toBe(0);
    expect(eligibleHomeMissions(data)).toEqual([]);
  });
  it("reuses the Home entitlement filter and hides missing entitlements", () => {
    const fixture = { core: null, bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 20 }] };
    expect(eligibleHomeMissions(missionsDashboardSchema.parse(fixture))).toEqual([]);
    const data = missionsDashboardSchema.parse({ ...fixture, entitlements: { included_coaching_per_week: 1 } });
    expect(eligibleHomeMissions(data).map((mission) => mission.kind)).toEqual(["coaching"]);
  });
  it.each([
    { core: { completed: 0, target: 0, days: Array(7).fill(false) } },
    { core: null, bonusMissions: [{ kind: "physio", points: 20 }] },
    { core: null, bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "recovery", points: 15 }] },
    { core: null, email: "fixture-private@example.test" },
  ])("rejects invalid or unrelated data", (fixture) => {
    expect(missionsDashboardSchema.safeParse(fixture).success).toBe(false);
  });
});
