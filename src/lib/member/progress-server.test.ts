// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn(), from: vi.fn(), after: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { getMemberProgress } from "./progress.server";

// Home and Missions read everything in one call (my_home, migration 20261208100000; live load test, 8 Dec).
const now = Date.parse("2026-12-08T03:00:00Z");
const member = { id: "m1", first_name: "Sam", nickname: null, status: "active", link_issue: null, entitlements: { current: true }, clubfit_member_id: "ANON-1", backfilled_at: "2026-12-01T00:00:00Z" };
const answer = {
  member,
  settings: { timezone: "Australia/Sydney", core_checkins_per_week: 3 },
  days: [{ local_date: "2026-12-08", kinds: ["gym"] }, { local_date: "2026-12-07", kinds: ["gym"] }],
  balance: 120,
  season: null, joined: [], away: [], completions: [], holiday: [], shares: [],
  assigned: [{ completed_at: null, workouts: { id: "w1", title: "Legs", coach_name: "Coach", note: null, due_on: "2026-12-12", points: 20,
    workout_exercises: [{ position: 2, name: "Row", detail: null }, { position: 1, name: "Squat", detail: "5x5" }] } }],
  everyone: [{ id: "w2", title: "For everyone", coach_name: "Coach", note: null, due_on: "2026-12-10", points: 10, workout_exercises: [] }],
  ledger: [], workout_start: null, season_points: 0, game_plan: [], competes: true,
};
function client(result: { data: unknown; error: unknown }) {
  mocks.rpc.mockResolvedValue(result);
  return { auth: { getClaims: async () => ({ data: { claims: { sub: "u1" } }, error: null }) }, rpc: mocks.rpc, from: mocks.from };
}
beforeEach(() => vi.resetAllMocks());

describe("getMemberProgress", () => {
  it("makes one database call, with the season, recap window and sources the separate reads used", async () => {
    mocks.createClient.mockResolvedValue(client({ data: answer, error: null }));
    const progress = await getMemberProgress(now);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("my_home", {
      p_season_from: "2026-12-07", p_ledger_since: "2026-11-23T03:00:00.000Z", p_ledger_sources: ["season_mission", "story_share", "workout"],
    });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(progress.kind).toBe("linked");
    if (progress.kind !== "linked") return;
    expect(progress.home.points).toBe(120);
    expect(progress.home.displayName).toBe("Sam");
    // Workouts as before: open ones first, soonest due first, exercises in order.
    expect(progress.home.workouts?.map((w) => w.id)).toEqual(["w2", "w1"]);
    expect(progress.home.workouts?.[1]?.exercises).toEqual([{ name: "Squat", detail: "5x5" }, { name: "Row", detail: null }]);
  });
  it("can't read: unavailable; no member row or not active: unlinked", async () => {
    mocks.createClient.mockResolvedValue(client({ data: null, error: { message: "boom" } }));
    expect((await getMemberProgress(now)).kind).toBe("unavailable");
    mocks.createClient.mockResolvedValue(client({ data: { ...answer, member: null }, error: null }));
    expect(await getMemberProgress(now)).toEqual({ kind: "unlinked", linkIssue: null });
    mocks.createClient.mockResolvedValue(client({ data: { ...answer, member: { ...member, status: "pending_link", link_issue: "email_mismatch" } }, error: null }));
    expect(await getMemberProgress(now)).toEqual({ kind: "unlinked", linkIssue: "email_mismatch" });
  });
  it("a staff member (i_compete false) is a coach on the season card", async () => {
    const season = { id: "s1", slug: "summer", name: "Summer", label: "Summer", starts_on: "2026-12-07", ends_on: "2027-01-17", target_sessions: 20,
      away_per_week: 1, holiday_weeks_max: 1, mission_points: 10, share_points: 10, bonus_points: [100, 60, 30], season_missions: [] };
    mocks.createClient.mockResolvedValue(client({ data: { ...answer, season, joined: [{ season_id: "s1", singlet_size: null }], competes: false }, error: null }));
    const progress = await getMemberProgress(now);
    expect(progress.kind === "linked" && progress.home.season?.coach).toBe(true);
  });
});
