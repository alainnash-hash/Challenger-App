import { describe, expect, it } from "vitest";
import { survivorOverview, type OverviewRows } from "./survivor-overview";

// Synthetic members and numbers.
const season = { id: "s1", name: "Summer Survivor", opens_on: "2026-12-04", starts_on: "2026-12-07", ends_on: "2027-01-25", target_sessions: 12 };
const base: OverviewRows = {
  season,
  members: [{ id: "a", memberNumber: "T-0001", joinedAt: "2026-12-04T01:00:00.000Z" }, { id: "b", memberNumber: "T-0002", joinedAt: "2026-12-04T02:00:00.000Z" }],
  days: [
    { member_id: "a", local_date: "2026-12-04", kinds: ["gym"] },
    { member_id: "a", local_date: "2026-12-08", kinds: ["physio"] },
    { member_id: "a", local_date: "2026-12-09", kinds: [] },
    { member_id: "b", local_date: "2026-12-03", kinds: ["gym"] },
  ],
  away: [{ member_id: "b", local_date: "2026-12-10" }],
  completions: [{ member_id: "a", mission_id: "gym3", completed_on: "2026-12-10" }, { member_id: "a", mission_id: "app1", completed_on: "2026-12-05" }],
  gymMissionIds: ["gym3"],
  holidayWeeks: [{ member_id: "b", week_start: "2026-12-07" }],
};

describe("Survivor overview for staff", () => {
  it("counts each member's own and public sessions, missions and last session day", () => {
    const overview = survivorOverview(base, "2026-12-11");
    // From week 1 the 4 Dec pre-season visit no longer counts (testing only).
    expect(overview.members[0]).toEqual({
      memberNumber: "T-0001", joinedAt: "2026-12-04T01:00:00.000Z", sessions: 2, publicSessions: 1, publicPoints: 0, target: 12,
      onTrack: true, reached: false, singletSize: null, holiday: false, missionsDone: 2, lastSessionDay: "2026-12-10",
    });
    // The 3 Dec visit is before the season opened.
    expect(overview.members[1]).toMatchObject({ memberNumber: "T-0002", sessions: 1, publicSessions: 1, holiday: true, missionsDone: 0 });
    expect(overview).toMatchObject({ joined: 2, holidayNow: 1, reached: 0, season: { week: 1, startsOn: "2026-12-07", opensOn: "2026-12-04", target: 12 } });
  });
  it("pre-season days count while the pre-season runs, then not from week 1; reached and the singlet size", () => {
    expect(survivorOverview(base, "2026-12-05").members[0]).toMatchObject({ sessions: 1, publicSessions: 1 });
    const done = survivorOverview({ ...base, season: { ...season, target_sessions: 2 },
      members: [{ ...base.members[0]!, singletSize: "womens-m" }] }, "2026-12-11");
    expect(done.members[0]).toMatchObject({ sessions: 2, reached: true, singletSize: "womens-m" });
    expect(done.reached).toBe(1);
  });
  it("a coach (staff or not competing) never counts as having earned the singlet, and is marked for the order list", () => {
    // Nash, 8 Dec: "use app, never compete". Their progress still shows; their size stays as it was.
    const done = survivorOverview({ ...base, season: { ...season, target_sessions: 2 },
      members: [{ ...base.members[0]!, singletSize: "mens-xl", coach: true }] }, "2026-12-11");
    expect(done.members[0]).toMatchObject({ sessions: 2, reached: false, singletSize: "mens-xl", coach: true });
    expect(done.reached).toBe(0);
  });
  it("the singlet pre-order list: every joined member is listed with their size (or none), reached or not, and the cut-off comes with the season", () => {
    const rows = { ...base, season: { ...season, singlet_order_cutoff: "2027-01-10" },
      members: [{ ...base.members[0]!, singletSize: "mens-l" }, { ...base.members[1]! }] };
    const overview = survivorOverview(rows, "2026-12-11");
    // Neither has reached 12 sessions: the one who ordered ahead is still on the list with their size.
    expect(overview.members.map((member) => [member.memberNumber, member.reached, member.singletSize])).toEqual([["T-0001", false, "mens-l"], ["T-0002", false, null]]);
    expect(overview.season).toMatchObject({ singletOrderCutoff: "2027-01-10" });
    expect(overview.joined).toBe(2);
    // No cut-off on a season: the key is simply absent.
    expect(Object.keys(survivorOverview(base, "2026-12-11").season!)).not.toContain("singletOrderCutoff");
    expect(Object.keys(survivorOverview({ ...base, season: { ...season, singlet_order_cutoff: null } }, "2026-12-11").season!)).not.toContain("singletOrderCutoff");
  });
  it("Evan's season: public points shown; reached needs the points target too, checked on the own total (never sent)", () => {
    const rows = { ...base, season: { ...season, target_sessions: 2, target_points: 600 },
      publicPoints: [{ member_id: "a", points: 550 }], ownPoints: [{ member_id: "a", points: 600 }] };
    const reached = survivorOverview(rows, "2026-12-11");
    expect(reached.members[0]).toMatchObject({ publicPoints: 550, reached: true });
    expect(reached.season).toMatchObject({ targetPoints: 600 });
    expect(Object.keys(reached.members[0]!)).not.toContain("points");
    const short = survivorOverview({ ...rows, ownPoints: [{ member_id: "a", points: 599 }] }, "2026-12-11");
    expect(short.members[0]?.reached).toBe(false);
    expect(short.reached).toBe(0);
  });
  it("on track: sessions at least the share of the target for the days already past", () => {
    // 53 days from 4 Dec to 25 Jan; by 25 Dec, 21 days have passed: round(12 x 21 / 53) = 5.
    const overview = survivorOverview(base, "2026-12-25");
    expect(overview.members.map((member) => member.onTrack)).toEqual([false, false]);
    // On the opening day nobody is behind.
    expect(survivorOverview(base, "2026-12-04").members.every((member) => member.onTrack)).toBe(true);
  });
  it("pre-season: week 0, and the holiday week is the short one; null before it opens", () => {
    const overview = survivorOverview({ ...base, holidayWeeks: [{ member_id: "a", week_start: "2026-12-04" }] }, "2026-12-05");
    expect(overview.season?.week).toBe(0);
    expect(overview.holidayNow).toBe(1);
    expect(survivorOverview(base, "2026-12-03").season?.week).toBeNull();
    expect(survivorOverview({ ...base, season: { ...season, opens_on: null } }, "2026-12-08").season).not.toHaveProperty("opensOn");
  });
  it("no season: season null and no members", () => {
    expect(survivorOverview({ ...base, season: null }, "2026-12-05")).toEqual({ season: null, joined: 0, onTrack: 0, reached: 0, holidayNow: 0, members: [] });
  });
  it("never returns names, emails or kinds", () => {
    const text = JSON.stringify(survivorOverview(base, "2026-12-11"));
    expect(text).not.toMatch(/physio|gym"|@|kinds/);
  });
});
