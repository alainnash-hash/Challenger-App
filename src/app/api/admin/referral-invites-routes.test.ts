import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), invites: vi.fn(), inviteStep: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, referralInvites: mocks.invites, referralInviteStep: mocks.inviteStep }),
}));
import { GET as list } from "./referral-invites/route";
import { POST as step } from "./referral-invites/step/route";

// Bring a friend v2 (Nash, 17 Dec): the sync pulls friends' invites, checks them against the gym's member list and
// reports each step. The database side is proved in PGlite (src/lib/referrals/invites-db.test.ts). Synthetic data.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "0b0b0b0b-1c1c-4d2d-8e3e-4f4f4f4f4f4f", name: "AHP sync" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const get = (query: string, authorization: string | null = `Bearer ${key}`) =>
  new Request(`https://rewards.example.test/api/admin/referral-invites${query}`, { headers: authorization ? { authorization } : {} });
const post = (body: unknown, authorization = `Bearer ${key}`) => new Request("https://rewards.example.test/api/admin/referral-invites/step", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});
const row = { id, referrerNumber: "ANON0001", firstName: "Alex", lastName: "Ng", email: "alex@example.test", mobile: "+61412345678",
  createdAt: "2026-12-17T01:00:00+00:00", expiresAt: "2027-02-15T01:00:00+00:00", state: "new", joinedMemberNumber: null, joinedOn: null };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.invites.mockResolvedValue([row]);
});

describe("GET /api/admin/referral-invites", () => {
  it("lists new invites by default (100), or those waiting to join; oldest first, page after page; capped at 200", async () => {
    const response = await list(get(""));
    expect([response.status, await response.json()]).toEqual([200, { rows: [row] }]);
    expect(mocks.invites).toHaveBeenLastCalledWith("new", 100, null);
    await list(get("?state=lead_created&limit=500"));
    expect(mocks.invites).toHaveBeenLastCalledWith("lead_created", 200, null);
    await list(get(`?state=lead_created&after=${row.id}`));
    expect(mocks.invites).toHaveBeenLastCalledWith("lead_created", 100, row.id);
  });
  it("400 for a bad state or limit, 401 without the key, 503 when the database fails; GET only", async () => {
    for (const q of ["?state=joined", "?state=confirmed", "?state=all", "?limit=0", "?after=not-a-uuid"]) expect((await list(get(q))).status, q).toBe(400);
    expect((await list(get("", null))).status).toBe(401);
    expect(mocks.invites).not.toHaveBeenCalled();
    mocks.invites.mockRejectedValueOnce(new Error("down"));
    expect((await list(get(""))).status).toBe(503);
    const routes = await import("./referral-invites/route");
    expect(Object.keys(routes).filter((name) => /^[A-Z]+$/.test(name))).toEqual(["GET"]);
  });
});

describe("POST /api/admin/referral-invites/step", () => {
  it("lead_created is audited as referral_invite.lead_created with the invite's id only", async () => {
    mocks.inviteStep.mockResolvedValue("done");
    const response = await step(post({ id, step: "lead_created", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.inviteStep).toHaveBeenCalledWith(id, "lead_created", null, null, "AHP sync");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "referral_invite.lead_created", null, expect.objectContaining({ inviteId: id }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toMatch(/Alex|alex@|412345678/);
  });
  it("joined takes the new member number (upper-cased) and the day the plan started; only joined takes them", async () => {
    mocks.inviteStep.mockResolvedValue("done");
    expect((await step(post({ id, step: "joined", memberNumber: "anon0002", joinedOn: "2026-12-20", actor, requestId }))).status).toBe(200);
    expect(mocks.inviteStep).toHaveBeenCalledWith(id, "joined", "ANON0002", "2026-12-20", "AHP sync");
    for (const body of [
      { id, step: "joined", memberNumber: "ANON0002", actor, requestId },
      { id, step: "joined", joinedOn: "2026-12-20", actor, requestId },
      { id, step: "joined", memberNumber: "ANON0002", joinedOn: "2026-02-30", actor, requestId },
      { id, step: "confirmed", memberNumber: "ANON0002", joinedOn: "2026-12-20", actor, requestId },
      { id, step: "confirmed", actor, requestId },
      { id, step: "cancelled", actor, requestId },
    ]) expect((await step(post(body))).status, JSON.stringify(body)).toBe(400);
  });
  it("a retry with the same requestId gets the first answer without running the step again", async () => {
    mocks.claim.mockResolvedValue({ response: { status: 200, body: { ok: true, state: "done" } } });
    const response = await step(post({ id, step: "lead_created", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.inviteStep).not.toHaveBeenCalled();
  });
  it("maps every answer: already 200 (not audited), not_found 404, invalid 400, and 409 for the rest", async () => {
    mocks.inviteStep.mockResolvedValue("already");
    expect(await (await step(post({ id, step: "lead_created", actor, requestId }))).json()).toEqual({ ok: true, state: "already" });
    expect(mocks.audit).not.toHaveBeenCalled();
    mocks.inviteStep.mockResolvedValue("not_found");
    expect((await step(post({ id, step: "not_new", actor, requestId }))).status).toBe(404);
    mocks.inviteStep.mockResolvedValue("invalid");
    expect((await step(post({ id, step: "not_new", actor, requestId }))).status).toBe(400);
    for (const answer of ["taken", "wrong_state", "expired"]) {
      mocks.inviteStep.mockResolvedValue(answer);
      const response = await step(post({ id, step: "lead_created", actor, requestId }));
      expect([response.status, await response.json()]).toEqual([409, { error: answer }]);
    }
  });
  it("400 for a bad body, 401 without the key, 503 (requestId freed) when the database fails", async () => {
    for (const body of [
      { id, step: "lead_created", actor },
      { id, step: "lead_created", requestId },
      { id: "not-a-uuid", step: "lead_created", actor, requestId },
      { id, step: "payout_given", actor, requestId },
      { id, step: "lead_created", actor, requestId, extra: 1 },
    ]) expect((await step(post(body))).status, JSON.stringify(body)).toBe(400);
    expect((await step(post({ id, step: "lead_created", actor, requestId }, "Bearer wrong"))).status).toBe(401);
    expect(mocks.inviteStep).not.toHaveBeenCalled();
    mocks.inviteStep.mockRejectedValue(new Error("down"));
    expect((await step(post({ id, step: "lead_created", actor, requestId }))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
});
