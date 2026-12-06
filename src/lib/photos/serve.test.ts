import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), download: vi.fn(), drain: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("./storage", () => ({ downloadPhotoFile: mocks.download }));
vi.mock("./purge", () => ({ drainPhotoQueueQuietly: mocks.drain }));
import { removeOwnPhoto, servePhoto } from "./serve";

// Synthetic ids; Supabase and Storage are mocked (the database rules are proved in PGlite, outside the repo).
const origin = "https://rewards.example.test";
const photoId = "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9";
const row = { path: "member-1/photo-1.jpg", thumb_path: "member-1/photo-1-t.jpg" };
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).buffer;
const get = (query = "") => new Request(`${origin}/api/community/photo/${photoId}${query}`);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockResolvedValue({ data: [row], error: null });
  mocks.download.mockResolvedValue(bytes);
});

describe("GET /api/community/photo/<id>", () => {
  it("serves the picture after the database says this member may see it: image/jpeg, a short private cache, no Storage address", async () => {
    const response = await servePhoto(get(), photoId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe('inline; filename="photo.jpg"');
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes));
    expect(mocks.rpc).toHaveBeenCalledWith("community_photo_access", { p_photo: photoId });
    expect(mocks.download).toHaveBeenCalledWith(row.path);
    expect([...response.headers.keys()].join()).not.toMatch(/location|supabase/);
  });
  it("?size=thumb serves the small copy", async () => {
    await servePhoto(get("?size=thumb"), photoId);
    expect(mocks.download).toHaveBeenCalledWith(row.thumb_path);
    await servePhoto(get("?size=huge"), photoId);
    expect(mocks.download).toHaveBeenLastCalledWith(row.path);
  });
  it("a photo whose post staff just hid is not served on the very next request", async () => {
    expect((await servePhoto(get(), photoId)).status).toBe(200);
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.download.mockClear();
    const response = await servePhoto(get(), photoId);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("hidden, held (not yours), unknown and not-a-uuid are all the same 404, so nobody learns which files exist", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    const unknown = await servePhoto(get(), photoId);
    const malformed = await servePhoto(get(), "not-a-uuid");
    expect([unknown.status, malformed.status]).toEqual([404, 404]);
    expect(await unknown.json()).toEqual(await malformed.json());
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("401 when signed out, without asking the database", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await servePhoto(get(), photoId);
    expect(response.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("429 / 503 from the viewing rate limit, before anything is read", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect((await servePhoto(get(), photoId)).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await servePhoto(get(), photoId)).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith("member-photo-view", "user-1", 600, 60);
  });
  it("404 when the file itself is missing, 503 without detail on database or Storage errors", async () => {
    mocks.download.mockResolvedValue(null);
    expect((await servePhoto(get(), photoId)).status).toBe(404);
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("connection string secret") });
    const failed = await servePhoto(get(), photoId);
    expect(failed.status).toBe(503);
    expect(JSON.stringify(await failed.json())).toBe('{"error":"unavailable"}');
    mocks.rpc.mockRejectedValue(new Error("boom"));
    expect((await servePhoto(get(), photoId)).status).toBe(503);
  });
});

describe("DELETE /api/community/photo/<id> (a member takes the photo off their own post)", () => {
  const del = (headers: Record<string, string> = { origin }) => new Request(`${origin}/api/community/photo/${photoId}`, { method: "DELETE", headers });
  it("removes it and clears the queued files straight away", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "removed" }, error: null });
    const response = await removeOwnPhoto(del(), photoId);
    expect([response.status, await response.json()]).toEqual([200, { result: "removed" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("community_remove_photo", { p_photo: photoId });
    expect(mocks.drain).toHaveBeenCalledTimes(1);
  });
  it("404 for a photo that isn't theirs or doesn't exist, 403 for another site, 401 signed out, 403 not_linked", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "not_found" }, error: null });
    expect((await removeOwnPhoto(del(), photoId)).status).toBe(404);
    expect(mocks.drain).not.toHaveBeenCalled();
    expect((await removeOwnPhoto(del({ origin: "https://evil.example" }), photoId)).status).toBe(403);
    expect((await removeOwnPhoto(del({}), photoId)).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await removeOwnPhoto(del(), photoId)).status).toBe(401);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.rpc.mockResolvedValue({ data: { result: "not_linked" }, error: null });
    expect((await removeOwnPhoto(del(), photoId)).status).toBe(403);
  });
  it("a malformed id is a 404 without touching the database; errors are 503 without detail", async () => {
    expect((await removeOwnPhoto(del(), "nope")).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("secret") });
    const failed = await removeOwnPhoto(del(), photoId);
    expect(failed.status).toBe(503);
    expect(JSON.stringify(await failed.json())).toBe('{"error":"unavailable"}');
  });
});
