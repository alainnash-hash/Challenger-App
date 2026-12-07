import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  memberRewards: vi.fn(), rewardGiven: vi.fn(), rewardKind: vi.fn(), communityGoal: vi.fn(), setCommunityGoal: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit,
    memberRewards: mocks.memberRewards, rewardGiven: mocks.rewardGiven, rewardKind: mocks.rewardKind, communityGoal: mocks.communityGoal, setCommunityGoal: mocks.setCommunityGoal,
  }),
}));
import { GET as listRewards } from "./rewards/route";
import { POST as rewardGiven } from "./rewards/given/route";
import { GET as getGoal, POST as setGoal } from "./community-goal/route";

// Synthetic key and ids; everything below the routes is mocked (the database rules are proved in PGlite, outside the repo).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
function call(path: string, body?: unknown, headers: Record<string, string> = {}, authorization = `Bearer ${key}`) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const row = { id, memberNumber: "T-0001", kind: "streak", ref: "4", reward: "Smoothie", earnedAt: "2026-12-08T01:00:00.000Z", givenAt: null, givenBy: null };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.rewardKind.mockResolvedValue("goal");
  // Most tests hand out goal rewards; the paused defaults have their own tests below.
  vi.stubEnv("GOAL_REWARDS", "on");
});

describe("GET /api/admin/rewards", () => {
  it("lists what is waiting by default, newest first, with exactly the agreed fields", async () => {
    mocks.memberRewards.mockResolvedValue([row, { ...row, id: "x", kind: "goal", ref: "2026-12", reward: "a free recovery session", givenAt: "2026-12-09T01:00:00.000Z", givenBy: "Reception One" }]);
    const response = await listRewards(call("/api/admin/rewards"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(Object.keys(body)).toEqual(["rows"]);
    expect(Object.keys(body.rows[0])).toEqual(["id", "memberNumber", "kind", "ref", "reward", "earnedAt", "givenAt", "givenBy"]);
    expect(mocks.memberRewards).toHaveBeenCalledWith("waiting", 50);
  });
  it("while streak rewards are held (the default), lists only goal rewards; switched on, both", async () => {
    mocks.memberRewards.mockResolvedValue([row, { ...row, id: "x", kind: "goal", ref: "2026-12", reward: "a free recovery session" }]);
    expect((await (await listRewards(call("/api/admin/rewards"))).json()).rows.map((r: { kind: string }) => r.kind)).toEqual(["goal"]);
    vi.stubEnv("STREAK_REWARDS", "on");
    expect((await (await listRewards(call("/api/admin/rewards"))).json()).rows.map((r: { kind: string }) => r.kind)).toEqual(["streak", "goal"]);
    vi.unstubAllEnvs();
  });
  it("with both kinds paused (the default; Nash, 7 Dec: \"just pause the staff\"), the list is empty", async () => {
    vi.unstubAllEnvs();
    mocks.memberRewards.mockResolvedValue([row, { ...row, id: "x", kind: "goal", ref: "2026-12", reward: "a free recovery session" }]);
    expect((await (await listRewards(call("/api/admin/rewards"))).json()).rows).toEqual([]);
  });
  it("passes state=all and a limit through, and caps the limit at 200", async () => {
    mocks.memberRewards.mockResolvedValue([]);
    await listRewards(call("/api/admin/rewards?state=all&limit=7"));
    expect(mocks.memberRewards).toHaveBeenLastCalledWith("all", 7);
    await listRewards(call("/api/admin/rewards?limit=5000"));
    expect(mocks.memberRewards).toHaveBeenLastCalledWith("waiting", 200);
  });
  it.each([["?state=bogus", "state"], ["?limit=0", "limit"], ["?limit=abc", "limit"], ["?limit=1.5", "limit"]])("400 for %s, naming the field", async (query, field) => {
    const response = await listRewards(call(`/api/admin/rewards${query}`));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field }]);
    expect(mocks.memberRewards).not.toHaveBeenCalled();
  });
  it("is key-only", async () => {
    expect((await listRewards(new Request("https://rewards.example.test/api/admin/rewards"))).status).toBe(401);
    expect((await listRewards(call("/api/admin/rewards", undefined, {}, "Bearer wrong"))).status).toBe(401);
    expect((await listRewards(call("/api/admin/rewards", undefined, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect((await listRewards(call("/api/admin/rewards", undefined, { cookie: "sb=1" }))).status).toBe(403);
    expect(mocks.memberRewards).not.toHaveBeenCalled();
  });
  it("503 without detail when the database fails", async () => {
    mocks.memberRewards.mockRejectedValue(new Error("connection string secret"));
    const response = await listRewards(call("/api/admin/rewards"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});

describe("POST /api/admin/rewards/given", () => {
  const body = { id, actor, requestId };
  const url = "/api/admin/rewards/given";
  it("hands a reward over: 200 given, audited with the reward id only", async () => {
    mocks.rewardGiven.mockResolvedValue("given");
    const response = await rewardGiven(call(url, body));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "given" }]);
    expect(mocks.rewardGiven).toHaveBeenCalledWith(id, "Reception One");
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "reward_given", null, expect.any(String));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "rewards.given", null, { requestId, rewardId: id });
  });
  it("a held streak reward is refused (409 held) and nothing is handed over; switched on, it goes through", async () => {
    mocks.rewardKind.mockResolvedValue("streak");
    mocks.rewardGiven.mockResolvedValue("given");
    const held = await rewardGiven(call(url, body));
    expect([held.status, await held.json()]).toEqual([409, { error: "held" }]);
    expect(mocks.rewardGiven).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    vi.stubEnv("STREAK_REWARDS", "on");
    expect((await rewardGiven(call(url, { ...body, requestId: "1e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" }))).status).toBe(200);
    vi.unstubAllEnvs();
  });
  it("a goal reward is held too while GOAL_REWARDS is off", async () => {
    vi.unstubAllEnvs();
    mocks.rewardKind.mockResolvedValue("goal");
    const held = await rewardGiven(call(url, body));
    expect([held.status, await held.json()]).toEqual([409, { error: "held" }]);
    expect(mocks.rewardGiven).not.toHaveBeenCalled();
  });
  it("already handed over: 200 already, and nothing is audited a second time", async () => {
    mocks.rewardGiven.mockResolvedValue("already");
    const response = await rewardGiven(call(url, body));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "already" }]);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("404 not_found and 400 invalid are stored as answers", async () => {
    mocks.rewardGiven.mockResolvedValue("not_found");
    expect([(await rewardGiven(call(url, body))).status, await (await rewardGiven(call(url, body))).json()]).toEqual([404, { error: "not_found" }]);
    mocks.rewardGiven.mockResolvedValue("invalid");
    expect((await rewardGiven(call(url, body))).status).toBe(400);
  });
  it("an unexpected answer is a 503 and frees the requestId for a retry (nothing is stored as the answer)", async () => {
    mocks.rewardGiven.mockResolvedValue("unavailable");
    expect((await rewardGiven(call(url, body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("a repeated requestId gets the first answer without handing over again; the same id for another reward is refused", async () => {
    mocks.claim.mockResolvedValueOnce({ response: { status: 200, body: { ok: true, state: "given" } } });
    const replay = await rewardGiven(call(url, body));
    expect([replay.status, await replay.json()]).toEqual([200, { ok: true, state: "given" }]);
    expect(mocks.rewardGiven).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce("conflict");
    expect((await rewardGiven(call(url, { ...body, id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a" }))).status).toBe(409);
  });
  it.each([
    ["a non-uuid id", { ...body, id: "123" }], ["no id", { actor, requestId }], ["an extra field", { ...body, reason: "x" }],
    ["no actor", { id, requestId }], ["a blank actor name", { ...body, actor: { ...actor, name: " " } }], ["no requestId", { id, actor }],
  ])("400 for %s, without calling the database", async (_label, input) => {
    expect((await rewardGiven(call(url, input))).status).toBe(400);
    expect(mocks.rewardGiven).not.toHaveBeenCalled();
  });
  it("is key-only", async () => {
    expect((await rewardGiven(call(url, body, {}, "Bearer wrong"))).status).toBe(401);
    expect((await rewardGiven(call(url, body, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect(mocks.rewardGiven).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/community-goal", () => {
  const goal = { month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4, current: 812, settled: false };
  it("returns this month's goal with the gym's check-ins so far", async () => {
    mocks.communityGoal.mockResolvedValue(goal);
    const response = await getGoal(call("/api/admin/community-goal"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(goal);
    expect(mocks.communityGoal).toHaveBeenCalledWith(undefined);
  });
  it("asks for another month with ?month=, and refuses anything that is not the first of a real month", async () => {
    mocks.communityGoal.mockResolvedValue({ ...goal, month: "2027-01-01", settled: true });
    await getGoal(call("/api/admin/community-goal?month=2027-01-01"));
    expect(mocks.communityGoal).toHaveBeenCalledWith("2027-01-01");
    for (const bad of ["2027-01-02", "2027-13-01", "2027-02-30", "Jan", "2027-01"]) {
      const response = await getGoal(call(`/api/admin/community-goal?month=${bad}`));
      expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field: "month" }]);
    }
  });
  it("a month with no goal yet comes back with nulls and the running total", async () => {
    mocks.communityGoal.mockResolvedValue({ month: "2027-01-01", target: null, reward: null, minVisits: null, current: 40, settled: false });
    expect(await (await getGoal(call("/api/admin/community-goal"))).json()).toEqual({ month: "2027-01-01", target: null, reward: null, minVisits: null, current: 40, settled: false });
  });
  it("is key-only; 503 without detail when the database fails or answers nothing", async () => {
    expect((await getGoal(call("/api/admin/community-goal", undefined, {}, "Bearer wrong"))).status).toBe(401);
    expect((await getGoal(call("/api/admin/community-goal", undefined, { cookie: "sb=1" }))).status).toBe(403);
    mocks.communityGoal.mockResolvedValue(null);
    expect((await getGoal(call("/api/admin/community-goal"))).status).toBe(503);
    mocks.communityGoal.mockRejectedValue(new Error("connection string secret"));
    const response = await getGoal(call("/api/admin/community-goal"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});

describe("POST /api/admin/community-goal", () => {
  const body = { month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4, actor, requestId };
  const url = "/api/admin/community-goal";
  it("saves: 200 saved, audited with what was set", async () => {
    mocks.setCommunityGoal.mockResolvedValue("saved");
    const response = await setGoal(call(url, body));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "saved" }]);
    expect(mocks.setCommunityGoal).toHaveBeenCalledWith({ month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4 });
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "goal_set", null, expect.any(String));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "goal.set", null, { requestId, month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4 });
  });
  it("a settled month is frozen: 409 settled, nothing audited", async () => {
    mocks.setCommunityGoal.mockResolvedValue("settled");
    const response = await setGoal(call(url, body));
    expect([response.status, await response.json()]).toEqual([409, { error: "settled" }]);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("the database's invalid is a 400; an unexpected answer is a 503 that frees the requestId", async () => {
    mocks.setCommunityGoal.mockResolvedValue("invalid");
    expect((await setGoal(call(url, body))).status).toBe(400);
    mocks.setCommunityGoal.mockResolvedValue("unavailable");
    expect((await setGoal(call(url, body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenLastCalledWith(requestId, { retry: true });
  });
  it("trims the reward words", async () => {
    mocks.setCommunityGoal.mockResolvedValue("saved");
    await setGoal(call(url, { ...body, reward: "  a smoothie  " }));
    expect(mocks.setCommunityGoal).toHaveBeenCalledWith(expect.objectContaining({ reward: "a smoothie" }));
  });
  it.each([
    ["a month that is not the first", { ...body, month: "2026-12-02" }], ["a month that is not a date", { ...body, month: "2026-02-30" }],
    ["a target of 0", { ...body, target: 0 }], ["a target over a million", { ...body, target: 1_000_001 }], ["a fractional target", { ...body, target: 10.5 }],
    ["a text target", { ...body, target: "1000" }], ["a blank reward", { ...body, reward: "  " }], ["a reward over 80 characters", { ...body, reward: "x".repeat(81) }],
    ["0 minimum visits", { ...body, minVisits: 0 }], ["32 minimum visits", { ...body, minVisits: 32 }], ["an extra field", { ...body, settled: false }],
    ["no actor", { ...body, actor: undefined }], ["no requestId", { ...body, requestId: undefined }],
  ])("400 for %s, without calling the database", async (_label, input) => {
    expect((await setGoal(call(url, input))).status).toBe(400);
    expect(mocks.setCommunityGoal).not.toHaveBeenCalled();
  });
  it("a repeated requestId gets the first answer; a changed body under the same id is refused; key-only", async () => {
    mocks.claim.mockResolvedValueOnce({ response: { status: 200, body: { ok: true, state: "saved" } } });
    expect((await setGoal(call(url, body))).status).toBe(200);
    expect(mocks.setCommunityGoal).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce("conflict");
    expect((await setGoal(call(url, { ...body, target: 2000 }))).status).toBe(409);
    expect((await setGoal(call(url, body, {}, "Bearer wrong"))).status).toBe(401);
    expect((await setGoal(call(url, body, { origin: "https://evil.example.test" }))).status).toBe(403);
  });
});
