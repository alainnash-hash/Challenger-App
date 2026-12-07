import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), resetDisplayName: vi.fn(), removeProfilePhoto: vi.fn(), drain: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/photos/purge", () => ({ drainPhotoQueueQuietly: mocks.drain }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit,
    resetDisplayName: mocks.resetDisplayName, removeProfilePhoto: mocks.removeProfilePhoto,
  }),
}));
import { POST as resetName } from "./member/display-name/route";
import { POST as removePhoto } from "./member/photo/route";

// Staff reset a display name or remove a profile photo (Jimmy's brief from Nash, 7 Dec). Synthetic key, ids and
// member numbers; the database side is proved in PGlite (src/lib/profile/profile-db.test.ts).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const call = (path: string, body: unknown, authorization = `Bearer ${key}`) => new Request(`https://rewards.example.test${path}`, {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
});

describe("POST /api/admin/member/display-name", () => {
  it("resets the name to the first name, audited with the staff member", async () => {
    mocks.resetDisplayName.mockResolvedValue("reset");
    const response = await resetName(call("/api/admin/member/display-name", { memberNumber: "t-0001", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "reset" }]);
    expect(mocks.resetDisplayName).toHaveBeenCalledWith("T-0001", "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "member.display_name_reset", null, { requestId, memberNumber: "T-0001" });
  });
  it("404 for an unknown member, 400 for a bad body, 401 without the key", async () => {
    mocks.resetDisplayName.mockResolvedValue("not_found");
    expect((await resetName(call("/api/admin/member/display-name", { memberNumber: "T-9999", actor, requestId }))).status).toBe(404);
    expect((await resetName(call("/api/admin/member/display-name", { memberNumber: "T-0001", actor }))).status).toBe(400);
    expect((await resetName(call("/api/admin/member/display-name", { memberNumber: "T-0001", actor, requestId }, "Bearer wrong"))).status).toBe(401);
  });
});

describe("POST /api/admin/member/photo", () => {
  it("removes the photo, audited, and drains the delete queue", async () => {
    mocks.removeProfilePhoto.mockResolvedValue("removed");
    const response = await removePhoto(call("/api/admin/member/photo", { memberNumber: "T-0001", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "removed" }]);
    expect(mocks.removeProfilePhoto).toHaveBeenCalledWith("T-0001");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "member.photo_remove", null, { requestId, memberNumber: "T-0001" });
    expect(mocks.drain).toHaveBeenCalled();
  });
  it("none when there was no photo (not audited), 404 for an unknown member", async () => {
    mocks.removeProfilePhoto.mockResolvedValue("none");
    expect(await (await removePhoto(call("/api/admin/member/photo", { memberNumber: "T-0001", actor, requestId }))).json()).toEqual({ ok: true, state: "none" });
    expect(mocks.audit).not.toHaveBeenCalled();
    mocks.removeProfilePhoto.mockResolvedValue("not_found");
    expect((await removePhoto(call("/api/admin/member/photo", { memberNumber: "T-9999", actor, requestId: "1e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" }))).status).toBe(404);
  });
});
