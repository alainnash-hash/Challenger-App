import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  limit: vi.fn(),
  read: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { checkAnonymousAccess } from "../../../scripts/check-rls.mjs";

const url = "https://supabase.example.test";
const publicKey = "fixture-publishable-key";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createClient.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ limit: mocks.limit });
  mocks.limit.mockReturnValue({ abortSignal: mocks.read });
  mocks.read.mockResolvedValue({ status: 200, data: [], count: 0, error: null });
});

describe("anonymous-access verification", () => {
  it("uses public credentials, checks every table and bounds every response", async () => {
    const log = vi.fn();

    expect(await checkAnonymousAccess(url, publicKey, log)).toBe(true);
    expect(mocks.createClient).toHaveBeenCalledWith(url, publicKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      "settings",
      "members",
      "points_ledger",
      "weekly_streaks",
      "membership_rules",
      "admin_audit",
      "rate_limits",
      "attendance_days",
      "sync_events",
      "admin_requests",
      "seasons",
      "season_missions",
      "season_members",
      "holiday_weeks",
      "away_workouts",
      "workout_starts",
      "community_posts",
      "mission_completions",
      "share_claims",
      "benchmark_exercises",
      "benchmark_entries",
      "game_plan_goals",
      "recipes",
      "recipe_shares",
      "streak_milestones",
      "member_rewards",
      "community_goals",
      "community_goal_progress",
      "tv_announcements",
      "tv_days",
      "member_badges",
      "community_photos",
      "storage_purge_queue",
      "high_fives",
      "workouts",
      "workout_exercises",
      "workout_assignments",
      "community_replies",
      "week_winners",
      "week_awards",
      "season_winners",
      "security_events",
      "security_event_drops",
      "display_name_changes",
      "profile_photos",
      "non_competitors",
      "recovery_logs",
      "recovery_log_seq",
      "referral_codes",
      "referral_invites",
    ]);
    expect(mocks.limit).toHaveBeenCalledTimes(50);
    expect(mocks.limit).toHaveBeenCalledWith(1);
    expect(log).toHaveBeenCalledTimes(50);
  });

  it.each([401, 403])(
    "accepts an explicit Postgres permission denial with HTTP %s",
    async (status) => {
      mocks.read.mockResolvedValue({
        status, data: null, count: null, error: { code: "42501" },
      });

      expect(await checkAnonymousAccess(url, publicKey, vi.fn())).toBe(true);
    },
  );

  it("fails if a row is readable and never logs row values", async () => {
    mocks.read.mockResolvedValueOnce({
      status: 200,
      data: [{ private_fixture: "fixture-value-not-for-logs" }],
      count: 1,
      error: null,
    });
    const log = vi.fn();

    expect(await checkAnonymousAccess(url, publicKey, log)).toBe(false);
    expect(mocks.from).toHaveBeenCalledTimes(50);
    expect(log.mock.calls.flat().join(" ")).not.toContain("fixture-value-not-for-logs");
  });

  it.each([
    { status: 401, code: "PGRST301" },
    { status: 404, code: "42P01" },
    { status: 503, code: "PGRST000" },
    { status: 403, code: "unknown" },
  ])("does not mistake HTTP $status ($code) for proven RLS protection", async ({ status, code }) => {
    mocks.read.mockResolvedValueOnce({ status, data: null, count: null, error: { code } });

    expect(await checkAnonymousAccess(url, publicKey, vi.fn())).toBe(false);
  });

  it("fails a malformed successful response", async () => {
    mocks.read.mockResolvedValueOnce({ status: 200, data: null, count: null, error: null });

    expect(await checkAnonymousAccess(url, publicKey, vi.fn())).toBe(false);
  });

  it("fails network errors without logging their contents and checks the remaining tables", async () => {
    mocks.read.mockRejectedValueOnce(new Error("fixture-sensitive-network-details"));
    const log = vi.fn();

    expect(await checkAnonymousAccess(url, publicKey, log)).toBe(false);
    expect(mocks.from).toHaveBeenCalledTimes(50);
    expect(log.mock.calls.flat().join(" ")).not.toContain("fixture-sensitive-network-details");
  });
});
