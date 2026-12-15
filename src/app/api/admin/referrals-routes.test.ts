import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), referrals: vi.fn(), referralStep: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, referrals: mocks.referrals, referralStep: mocks.referralStep }),
}));
import { GET as list } from "./referrals/route";
import { POST as step } from "./referrals/step/route";

// Bring a friend (Nash, 15 Dec): the dashboard's list and staff steps. The database side is proved in PGlite
// (src/lib/referrals/referrals-db.test.ts). Synthetic key, ids, names and member numbers.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const get = (query: string, authorization: string | null = `Bearer ${key}`) =>
  new Request(`https://rewards.example.test/api/admin/referrals${query}`, { headers: authorization ? { authorization } : {} });
const post = (body: unknown, authorization = `Bearer ${key}`) => new Request("https://rewards.example.test/api/admin/referrals/step", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});
const row = { id, memberNumber: "ANON0001", friendName: "Sam", createdAt: "2026-12-15T01:00:00+00:00", cameInAt: null, cameInBy: null, points: 0,
  joinedMemberNumber: null, joinedAt: null, joinedBy: null, payoutGivenAt: null, payoutGivenBy: null, dismissedAt: null, dismissedBy: null };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.referrals.mockResolvedValue([row]);
});

describe("GET /api/admin/referrals", () => {
  it("lists open referrals by default (100), or all; the limit is capped at 200", async () => {
    const response = await list(get(""));
    expect([response.status, await response.json()]).toEqual([200, { rows: [row] }]);
    expect(mocks.referrals).toHaveBeenLastCalledWith("open", 100);
    await list(get("?state=all&limit=500"));
    expect(mocks.referrals).toHaveBeenLastCalledWith("all", 200);
  });
  it("400 for a bad state or limit, 401 without the key, 503 when the database fails; GET only", async () => {
    for (const q of ["?state=paid", "?limit=0", "?limit=x"]) expect((await list(get(q))).status, q).toBe(400);
    expect((await list(get("", null))).status).toBe(401);
    expect(mocks.referrals).not.toHaveBeenCalled();
    mocks.referrals.mockRejectedValueOnce(new Error("down"));
    expect((await list(get(""))).status).toBe(503);
    const routes = await import("./referrals/route");
    expect(Object.keys(routes).filter((name) => /^[A-Z]+$/.test(name))).toEqual(["GET"]);
  });
});

describe("POST /api/admin/referrals/step", () => {
  it("came_in pays the member, audited as referral.came_in with the referral's id only", async () => {
    mocks.referralStep.mockResolvedValue("done");
    const response = await step(post({ id, step: "came_in", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.referralStep).toHaveBeenCalledWith(id, "came_in", null, "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "referral.came_in", null, expect.objectContaining({ referralId: id }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("Sam");
  });
  it("joined takes the friend's new member number (upper-cased); other steps refuse one", async () => {
    mocks.referralStep.mockResolvedValue("done");
    expect((await step(post({ id, step: "joined", memberNumber: "anon0002", actor, requestId }))).status).toBe(200);
    expect(mocks.referralStep).toHaveBeenCalledWith(id, "joined", "ANON0002", "Reception One");
    for (const body of [{ id, step: "joined", actor, requestId }, { id, step: "came_in", memberNumber: "ANON0002", actor, requestId }])
      expect((await step(post(body))).status, JSON.stringify(body)).toBe(400);
  });
  it("answers already (not audited), 404, and 409 taken / not_joined / dismissed", async () => {
    mocks.referralStep.mockResolvedValue("already");
    expect(await (await step(post({ id, step: "payout_given", actor, requestId }))).json()).toEqual({ ok: true, state: "already" });
    expect(mocks.audit).not.toHaveBeenCalled();
    mocks.referralStep.mockResolvedValue("not_found");
    expect((await step(post({ id, step: "dismiss", actor, requestId }))).status).toBe(404);
    for (const answer of ["taken", "not_joined", "dismissed"]) {
      mocks.referralStep.mockResolvedValue(answer);
      const response = await step(post({ id, step: "payout_given", actor, requestId }));
      expect([response.status, await response.json()]).toEqual([409, { error: answer }]);
    }
  });
  it("400 for a bad body, 401 without the key, 503 (requestId freed) when the database fails", async () => {
    for (const body of [
      { id, step: "came_in", actor },
      { id: "not-a-uuid", step: "came_in", actor, requestId },
      { id, step: "paid", actor, requestId },
      { id, step: "came_in", actor, requestId, extra: 1 },
      { id, step: "joined", memberNumber: "bad number!", actor, requestId },
    ]) expect((await step(post(body))).status, JSON.stringify(body)).toBe(400);
    expect((await step(post({ id, step: "came_in", actor, requestId }, "Bearer wrong"))).status).toBe(401);
    expect(mocks.referralStep).not.toHaveBeenCalled();
    mocks.referralStep.mockRejectedValue(new Error("down"));
    expect((await step(post({ id, step: "came_in", actor, requestId }))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
});
