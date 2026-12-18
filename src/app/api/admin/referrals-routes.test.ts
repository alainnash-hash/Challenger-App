import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), rewards: vi.fn(), rewardStep: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, referralRewards: mocks.rewards, referralRewardStep: mocks.rewardStep }),
}));
import { GET as list } from "./referrals/route";
import { POST as step } from "./referrals/step/route";

// Bring a friend v2 (Nash, 17 Dec: "Dashboard list"): staff see the members whose friend joined and stayed, hand over
// the gym's reward and tick it given. The database side is proved in PGlite (src/lib/referrals/invites-db.test.ts).
// Synthetic key, ids, names and member numbers.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const get = (query: string, authorization: string | null = `Bearer ${key}`) =>
  new Request(`https://rewards.example.test/api/admin/referrals${query}`, { headers: authorization ? { authorization } : {} });
const post = (body: unknown, authorization = `Bearer ${key}`) => new Request("https://rewards.example.test/api/admin/referrals/step", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});
const row = { id, memberNumber: "ANON0001", friendFirstName: "Sam", state: "confirmed", createdAt: "2026-12-17T01:00:00+00:00",
  joinedOn: "2026-12-20", points: 200, payoutGivenAt: null, payoutGivenBy: null };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.rewards.mockResolvedValue([row]);
});

describe("GET /api/admin/referrals", () => {
  it("lists rewards due by default (100), or every friend who joined; the limit is capped at 200", async () => {
    const response = await list(get(""));
    expect([response.status, await response.json()]).toEqual([200, { rows: [row] }]);
    expect(mocks.rewards).toHaveBeenLastCalledWith("due", 100);
    await list(get("?state=all&limit=500"));
    expect(mocks.rewards).toHaveBeenLastCalledWith("all", 200);
  });
  it("400 for a bad state or limit, 401 without the key, 503 when the database fails; GET only", async () => {
    for (const q of ["?state=open", "?limit=0", "?limit=x"]) expect((await list(get(q))).status, q).toBe(400);
    expect((await list(get("", null))).status).toBe(401);
    expect(mocks.rewards).not.toHaveBeenCalled();
    mocks.rewards.mockRejectedValueOnce(new Error("down"));
    expect((await list(get(""))).status).toBe(503);
    const routes = await import("./referrals/route");
    expect(Object.keys(routes).filter((name) => /^[A-Z]+$/.test(name))).toEqual(["GET"]);
  });
});

describe("POST /api/admin/referrals/step", () => {
  it("payout_given is audited as referral.payout_given with the invite's id only", async () => {
    mocks.rewardStep.mockResolvedValue("done");
    const response = await step(post({ id, step: "payout_given", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.rewardStep).toHaveBeenCalledWith(id, "payout_given", "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "referral.payout_given", null, expect.objectContaining({ inviteId: id }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("Sam");
  });
  // Nash, 18 Dec: the friend cancelled and was refunded, so staff take the member's points back.
  it("take_back is audited as referral.take_back", async () => {
    mocks.rewardStep.mockResolvedValue("done");
    const response = await step(post({ id, step: "take_back", actor, requestId }));
    expect(response.status).toBe(200);
    expect(mocks.rewardStep).toHaveBeenCalledWith(id, "take_back", "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "referral.take_back", null, expect.objectContaining({ inviteId: id }));
  });
  it("answers already (not audited), 404, 400 and 409 not_joined", async () => {
    mocks.rewardStep.mockResolvedValue("already");
    expect(await (await step(post({ id, step: "undo_payout", actor, requestId }))).json()).toEqual({ ok: true, state: "already" });
    expect(mocks.audit).not.toHaveBeenCalled();
    mocks.rewardStep.mockResolvedValue("not_found");
    expect((await step(post({ id, step: "payout_given", actor, requestId }))).status).toBe(404);
    mocks.rewardStep.mockResolvedValue("invalid");
    expect((await step(post({ id, step: "payout_given", actor, requestId }))).status).toBe(400);
    mocks.rewardStep.mockResolvedValue("not_joined");
    const response = await step(post({ id, step: "payout_given", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([409, { error: "not_joined" }]);
  });
  it("400 for a bad body (v1's steps are gone), 401 without the key, 503 (requestId freed) when the database fails", async () => {
    for (const body of [
      { id, step: "payout_given", actor },
      { id: "not-a-uuid", step: "payout_given", actor, requestId },
      { id, step: "came_in", actor, requestId },
      { id, step: "joined", memberNumber: "ANON0002", actor, requestId },
      { id, step: "payout_given", actor, requestId, extra: 1 },
    ]) expect((await step(post(body))).status, JSON.stringify(body)).toBe(400);
    expect((await step(post({ id, step: "payout_given", actor, requestId }, "Bearer wrong"))).status).toBe(401);
    expect(mocks.rewardStep).not.toHaveBeenCalled();
    mocks.rewardStep.mockRejectedValue(new Error("down"));
    expect((await step(post({ id, step: "payout_given", actor, requestId }))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
});
