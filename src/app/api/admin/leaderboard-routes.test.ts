import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  season: vi.fn(), week: vi.fn(), seasonRows: vi.fn(), weekWinners: vi.fn(), seasonWinners: vi.fn(), bonus: vi.fn(), awardWeek: vi.fn(), awardSeason: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, gymTimeZone: async () => "Australia/Melbourne",
    leaderboardSeason: mocks.season, weekStandings: mocks.week, seasonStandings: mocks.seasonRows, weekWinners: mocks.weekWinners,
    seasonWinners: mocks.seasonWinners, setBonusPoints: mocks.bonus, awardWeek: mocks.awardWeek, awardSeason: mocks.awardSeason,
  }),
}));
import { GET as leaderboard } from "./survivor/leaderboard/route";
import { POST as bonus } from "./survivor/bonus/route";
import { GET as cron } from "../cron/week-bonus/route";

// Synthetic keys, ids and member numbers; everything below the routes is mocked.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const cronSecret = "fixture-cron-secret-not-real-0123456789abcdef0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const season = { id: "s1", name: "Summer Survivor", opens_on: "2026-12-04", starts_on: "2026-12-07", ends_on: "2027-01-25", target_sessions: 21, bonus_points: [100, 60, 30] };

function call(path: string, body?: unknown, auth = `Bearer ${key}`) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(auth ? { authorization: auth } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key, CRON_SECRET: cronSecret });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.season.mockResolvedValue(season);
  mocks.week.mockResolvedValue([{ rank: 1, prizeRank: 1, memberNumber: "1126", publicSessions: 4, optedIn: false }]);
  mocks.seasonRows.mockResolvedValue([]);
  mocks.weekWinners.mockResolvedValue([]);
  mocks.seasonWinners.mockResolvedValue([]);
});

describe("GET /api/admin/survivor/leaderboard", () => {
  it("needs the admin key", async () => {
    expect((await leaderboard(call("/api/admin/survivor/leaderboard", undefined, "Bearer wrong-key-0123456789abcdef0123456789"))).status).toBe(401);
    expect(mocks.week).not.toHaveBeenCalled();
  });
  it("shows a season week with its winners and the bonus", async () => {
    mocks.weekWinners.mockResolvedValue([{ rank: 1, memberNumber: "1126", points: 100, awardedAt: "2026-12-14T00:00:05.000Z" }]);
    const response = await leaderboard(call("/api/admin/survivor/leaderboard?week=2026-12-07"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ week: "2026-12-07", weekEnd: "2026-12-13", preseason: false, bonusPoints: [100, 60, 30],
      rows: [{ rank: 1, prizeRank: 1, memberNumber: "1126", publicSessions: 4, optedIn: false }],
      winners: [{ rank: 1, memberNumber: "1126", points: 100 }] });
    expect(body.season).toMatchObject({ id: "s1", target: 21 });
    expect(mocks.week).toHaveBeenCalledWith("2026-12-07");
  });
  it("refuses a day that isn't a season week start, and unknown parameters", async () => {
    expect((await leaderboard(call("/api/admin/survivor/leaderboard?week=2026-12-08"))).status).toBe(400);
    expect((await leaderboard(call("/api/admin/survivor/leaderboard?week=8-12-2026"))).status).toBe(400);
    expect((await leaderboard(call("/api/admin/survivor/leaderboard?scope=all"))).status).toBe(400);
    expect((await leaderboard(call("/api/admin/survivor/leaderboard?scope=season&week=2026-12-07"))).status).toBe(400);
    expect(mocks.week).not.toHaveBeenCalled();
  });
  it("shows the season so far with the top-5 winners", async () => {
    const body = await (await leaderboard(call("/api/admin/survivor/leaderboard?scope=season"))).json();
    expect(body).toMatchObject({ scope: "season", rows: [], seasonWinners: [] });
    expect(mocks.seasonRows).toHaveBeenCalledOnce();
  });
  it("answers plainly with no season", async () => {
    mocks.season.mockResolvedValue(null);
    expect(await (await leaderboard(call("/api/admin/survivor/leaderboard"))).json()).toEqual({ season: null, week: null, rows: [], winners: [], bonusPoints: null });
  });
});

describe("POST /api/admin/survivor/bonus", () => {
  it("sets the top-3 bonus with a request id, and audits it", async () => {
    mocks.bonus.mockResolvedValue({ result: "updated", points: [120, 70, 40] });
    const response = await bonus(call("/api/admin/survivor/bonus", { points: [120, 70, 40], actor, requestId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, points: [120, 70, 40], requestId });
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "bonus_points", null, expect.any(String));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "bonus.update", null, expect.objectContaining({ points: [120, 70, 40] }));
  });
  it("refuses amounts out of range or not three, without touching the database", async () => {
    for (const points of [[100, 60], [100, 60, 30, 10], [600, 60, 30], [-1, 60, 30], [100.5, 60, 30]]) {
      expect((await bonus(call("/api/admin/survivor/bonus", { points, actor, requestId }))).status).toBe(400);
    }
    expect(mocks.bonus).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/week-bonus", () => {
  it("does nothing without the secret set, or without the right header", async () => {
    mocks.env.mockReturnValueOnce({ REWARDS_ADMIN_KEY: key });
    expect((await cron(call("/api/cron/week-bonus", undefined, `Bearer ${cronSecret}`))).status).toBe(503);
    expect((await cron(call("/api/cron/week-bonus", undefined, ""))).status).toBe(401);
    expect((await cron(call("/api/cron/week-bonus", undefined, `Bearer ${key}`))).status).toBe(401);
    expect(mocks.awardWeek).not.toHaveBeenCalled();
    expect(mocks.awardSeason).not.toHaveBeenCalled();
  });
  it("awards each finished week (never the pre-season), then the season", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T00:00:30Z")); // Mon 21 Dec, 11am Melbourne
    mocks.awardWeek.mockResolvedValueOnce({ result: "already" }).mockResolvedValueOnce({ result: "awarded", winners: 3 });
    mocks.awardSeason.mockResolvedValue({ result: "not_finished" });
    const response = await cron(call("/api/cron/week-bonus", undefined, `Bearer ${cronSecret}`));
    expect(response.status).toBe(200);
    expect(mocks.awardWeek.mock.calls.map(([week]) => week)).toEqual(["2026-12-07", "2026-12-14"]);
    expect(await response.json()).toEqual({ today: "2026-12-21", weeks: [{ weekStart: "2026-12-07", result: "already" }, { weekStart: "2026-12-14", result: "awarded", winners: 3 }], seasonPrizes: { result: "not_finished" } });
  });
  it("keeps going when one week fails, and says so", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T00:00:30Z"));
    mocks.awardWeek.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ result: "awarded", winners: 2 });
    mocks.awardSeason.mockResolvedValue({ result: "not_finished" });
    const response = await cron(call("/api/cron/week-bonus", undefined, `Bearer ${cronSecret}`));
    expect(response.status).toBe(503);
    expect(mocks.awardWeek).toHaveBeenCalledTimes(2);
  });
});
