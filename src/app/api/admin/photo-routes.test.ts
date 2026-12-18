import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  photoPath: vi.fn(), deletePhoto: vi.fn(), approvePhoto: vi.fn(), download: vi.fn(), drain: vi.fn(), purge: vi.fn(), closeInvites: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit,
    photoPath: mocks.photoPath, deletePhoto: mocks.deletePhoto, approvePhoto: mocks.approvePhoto,
    closeExpiredReferralInvites: mocks.closeInvites,
  }),
}));
vi.mock("@/lib/photos/storage", () => ({ downloadPhotoFile: mocks.download }));
vi.mock("@/lib/photos/purge", () => ({ drainPhotoQueueQuietly: mocks.drain, runPhotoPurge: mocks.purge }));
import { GET as photoBytes } from "./community/photo/[id]/route";
import { POST as deletePhoto } from "./community/photo/[id]/delete/route";
import { POST as approvePhoto } from "./community/photo/[id]/approve/route";
import { GET as purgeCron } from "../cron/photo-purge/route";

// Synthetic key and ids; everything below the routes is mocked.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const cronSecret = "fixture-cron-secret-not-real-0123456789";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const params = (value = id) => ({ params: Promise.resolve({ id: value }) });
function call(path: string, body?: unknown, headers: Record<string, string> = {}, authorization = `Bearer ${key}`) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key, CRON_SECRET: cronSecret });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
});

describe("GET /api/admin/community/photo/<id> (staff see any photo)", () => {
  const url = `/api/admin/community/photo/${id}`;
  it("returns the picture, never cached", async () => {
    mocks.photoPath.mockResolvedValue("member-1/photo-1.jpg");
    mocks.download.mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff]).buffer);
    const response = await photoBytes(call(url), params());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.photoPath).toHaveBeenCalledWith(id);
    expect(mocks.download).toHaveBeenCalledWith("member-1/photo-1.jpg");
  });
  it("404 for an unknown photo or a missing file, 404 for a malformed id without a lookup", async () => {
    mocks.photoPath.mockResolvedValue(null);
    expect((await photoBytes(call(url), params())).status).toBe(404);
    mocks.photoPath.mockResolvedValue("member-1/photo-1.jpg");
    mocks.download.mockResolvedValue(null);
    expect((await photoBytes(call(url), params())).status).toBe(404);
    mocks.photoPath.mockClear();
    expect((await photoBytes(call(url), params("nope"))).status).toBe(404);
    expect(mocks.photoPath).not.toHaveBeenCalled();
  });
  it("is key-only: no key, wrong key, a browser Origin or a cookie never reach the database", async () => {
    expect((await photoBytes(new Request(`https://rewards.example.test${url}`), params())).status).toBe(401);
    expect((await photoBytes(call(url, undefined, {}, "Bearer wrong"), params())).status).toBe(401);
    expect((await photoBytes(call(url, undefined, { origin: "https://evil.example.test" }), params())).status).toBe(403);
    expect((await photoBytes(call(url, undefined, { cookie: "sb=1" }), params())).status).toBe(403);
    expect(mocks.photoPath).not.toHaveBeenCalled();
  });
  it("503 without detail when the database fails", async () => {
    mocks.photoPath.mockRejectedValue(new Error("connection string secret"));
    const response = await photoBytes(call(url), params());
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});

describe("staff delete a photo now", () => {
  const body = { actor, requestId };
  const url = `/api/admin/community/photo/${id}/delete`;
  it("deletes it, clears the queued files, and keeps the post", async () => {
    mocks.deletePhoto.mockResolvedValue("deleted");
    const response = await deletePhoto(call(url, body), params());
    expect([response.status, await response.json()]).toEqual([200, { state: "deleted" }]);
    expect(mocks.deletePhoto).toHaveBeenCalledWith(id, "Reception One");
    expect(mocks.drain).toHaveBeenCalledTimes(1);
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "photo_delete", null, expect.any(String));
  });
  it("404 not_found for an unknown photo (nothing to clear)", async () => {
    mocks.deletePhoto.mockResolvedValue("not_found");
    const response = await deletePhoto(call(url, body), params());
    expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
    expect(mocks.drain).not.toHaveBeenCalled();
  });
  it("a repeated requestId gets the first answer without deleting again; a changed one is refused", async () => {
    mocks.claim.mockResolvedValueOnce({ response: { status: 200, body: { state: "deleted" } } });
    const replay = await deletePhoto(call(url, body), params());
    expect([replay.status, await replay.json()]).toEqual([200, { state: "deleted" }]);
    expect(mocks.deletePhoto).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce("conflict");
    expect((await deletePhoto(call(url, body), params())).status).toBe(409);
  });
  it("400 for a bad body (extra field, no actor), 404 for a malformed id, key-only", async () => {
    expect((await deletePhoto(call(url, { ...body, reason: "x" }), params())).status).toBe(400);
    expect((await deletePhoto(call(url, { requestId }), params())).status).toBe(400);
    expect((await deletePhoto(call(url, body), params("nope"))).status).toBe(404);
    expect((await deletePhoto(call(url, body, { origin: "https://evil.example.test" }), params())).status).toBe(403);
    expect((await deletePhoto(call(url, body, {}, "Bearer wrong"), params())).status).toBe(401);
    expect(mocks.deletePhoto).not.toHaveBeenCalled();
  });
});

describe("staff approve a waiting photo", () => {
  const body = { actor, requestId };
  const url = `/api/admin/community/photo/${id}/approve`;
  it.each([["approved", 200, { state: "live" }], ["already", 409, { error: "already_live" }], ["not_found", 404, { error: "not_found" }]])("%s → %i", async (result, status, expected) => {
    mocks.approvePhoto.mockResolvedValue(result);
    const response = await approvePhoto(call(url, body), params());
    expect([response.status, await response.json()]).toEqual([status, expected]);
    expect(mocks.approvePhoto).toHaveBeenCalledWith(id, "Reception One");
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "photo_approve", null, expect.any(String));
  });
  it("is key-only and refuses a malformed id", async () => {
    expect((await approvePhoto(call(url, body, {}, "Bearer wrong"), params())).status).toBe(401);
    expect((await approvePhoto(call(url, body), params("nope"))).status).toBe(404);
    expect(mocks.approvePhoto).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/photo-purge (the daily clean-up)", () => {
  const url = "/api/cron/photo-purge";
  beforeEach(() => { mocks.closeInvites.mockResolvedValue(0); });
  it("runs with the cron secret and reports what it did", async () => {
    mocks.purge.mockResolvedValue({ hiddenPurged: 1, deleted: 4, failed: 0, orphansDeleted: 2 });
    mocks.closeInvites.mockResolvedValue(3);
    const response = await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`));
    expect([response.status, await response.json()]).toEqual([200, { hiddenPurged: 1, deleted: 4, failed: 0, orphansDeleted: 2, invitesClosed: 3 }]);
    expect(mocks.closeInvites).toHaveBeenCalledTimes(1);
  });
  // Bring a friend: invites still waiting after 60 days close and lose the friend's email and mobile. Each step is
  // on its own, so one failing never stops the other.
  it("still purges photos when closing old invites fails, and answers 503 so the failure shows", async () => {
    mocks.purge.mockResolvedValue({ hiddenPurged: 1, deleted: 4, failed: 0, orphansDeleted: 2 });
    mocks.closeInvites.mockRejectedValue(new Error("connection string secret"));
    const response = await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`));
    expect(mocks.purge).toHaveBeenCalledTimes(1);
    expect([response.status, await response.json()]).toEqual([503, { hiddenPurged: 1, deleted: 4, failed: 0, orphansDeleted: 2, invitesClosed: null }]);
  });
  it("still closes old invites when the photo purge throws", async () => {
    mocks.purge.mockRejectedValue(new Error("connection string secret"));
    mocks.closeInvites.mockResolvedValue(2);
    const response = await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`));
    expect(mocks.closeInvites).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
  it("refuses a missing or wrong secret, and never runs when no secret is configured", async () => {
    expect((await purgeCron(new Request(`https://rewards.example.test${url}`))).status).toBe(401);
    expect((await purgeCron(call(url, undefined, {}, "Bearer wrong"))).status).toBe(401);
    expect((await purgeCron(call(url, undefined, {}, `Bearer ${key}`))).status).toBe(401);
    mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
    expect((await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`))).status).toBe(503);
    expect(mocks.purge).not.toHaveBeenCalled();
    expect(mocks.closeInvites).not.toHaveBeenCalled();
  });
  it("answers 503 when some files failed to delete (the next run tries again), and without detail on an error", async () => {
    mocks.purge.mockResolvedValue({ hiddenPurged: 0, deleted: 0, failed: 2, orphansDeleted: 0 });
    expect((await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`))).status).toBe(503);
    mocks.purge.mockRejectedValue(new Error("connection string secret"));
    const response = await purgeCron(call(url, undefined, {}, `Bearer ${cronSecret}`));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});
