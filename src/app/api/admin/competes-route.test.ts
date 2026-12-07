import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), setCompetes: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, setCompetes: mocks.setCompetes }),
}));
import { POST } from "./member/competes/route";

// Staff take a member off the competition, or put them back (Nash, 8 Dec: "use app, never compete"), by member number
// so it holds before they link. Synthetic key, ids and numbers; the database side is proved in PGlite
// (src/lib/survivor/staff-db.test.ts).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const call = (body: unknown, authorization = `Bearer ${key}`) => new Request("https://rewards.example.test/api/admin/member/competes", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
});

describe("POST /api/admin/member/competes", () => {
  it("takes a number off the competition, audited with the staff member", async () => {
    mocks.setCompetes.mockResolvedValue("not_competing");
    const response = await POST(call({ memberNumber: "t-0001", competes: false, actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "not_competing" }]);
    expect(mocks.setCompetes).toHaveBeenCalledWith("T-0001", false, "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "member.competes_set", null, { requestId, memberNumber: "T-0001", competes: false });
  });
  it("puts a number back, and says when a staff plan keeps them out anyway", async () => {
    mocks.setCompetes.mockResolvedValue("competes");
    expect(await (await POST(call({ memberNumber: "T-0001", competes: true, actor, requestId }))).json()).toEqual({ ok: true, state: "competes" });
    mocks.setCompetes.mockResolvedValue("staff_plan");
    expect(await (await POST(call({ memberNumber: "T-0002", competes: true, actor, requestId: "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d" }))).json())
      .toEqual({ ok: true, state: "staff_plan" });
  });
  it("400 without a yes or no, 401 without the key", async () => {
    expect((await POST(call({ memberNumber: "T-0001", actor, requestId }))).status).toBe(400);
    expect((await POST(call({ memberNumber: "T-0001", competes: "no", actor, requestId }))).status).toBe(400);
    expect((await POST(call({ memberNumber: "T-0001", competes: false, actor, requestId }, "Bearer wrong"))).status).toBe(401);
    expect(mocks.setCompetes).not.toHaveBeenCalled();
  });
});
