// @vitest-environment node
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), upload: vi.fn(), download: vi.fn(), remove: vi.fn(), drain: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("@/lib/photos/storage", () => ({ uploadProfilePhotoFile: mocks.upload, downloadPhotoFile: mocks.download, removePhotoFiles: mocks.remove }));
vi.mock("@/lib/photos/purge", () => ({ drainPhotoQueueQuietly: mocks.drain }));
import { postDisplayName } from "./name";
import { postProfilePhoto, removeProfilePhoto, serveProfilePhoto } from "./photo";

// Profile photo + display name: the member's own routes. Supabase and Storage are mocked; the photo work is the
// real pipeline (sharp). Synthetic ids only.
const origin = "https://rewards.example.test";
const SENTINEL = "SENTINEL-MAKE-9F3";
let jpeg: Buffer;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#3278c8" } }).jpeg()
    .withExif({ IFD0: { Make: SENTINEL }, IFD3: { GPSLatitudeRef: "S", GPSDateStamp: "1999:09:09" } }).toBuffer();
});
const upload = (file: Buffer | null = jpeg, headers: Record<string, string> = { origin }) => {
  const form = new FormData();
  if (file) form.set("photo", new File([new Uint8Array(file)], "me.jpg", { type: "image/jpeg" }));
  return new Request(`${origin}/api/profile/photo`, { method: "POST", headers, body: form });
};
const name = (body: unknown, headers: Record<string, string> = { origin, "content-type": "application/json" }) =>
  new Request(`${origin}/api/profile/name`, { method: "POST", headers, body: JSON.stringify(body) });
const calls = (fn: string) => mocks.rpc.mock.calls.filter(([called]) => called === fn);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.upload.mockResolvedValue(true);
  mocks.remove.mockResolvedValue(true);
  mocks.rpc.mockImplementation(async (fn: string, args: { p_photo_id?: string }) =>
    fn === "set_profile_photo" ? { data: { result: "saved", photo: args.p_photo_id }, error: null } : { data: null, error: null });
});

describe("POST /api/profile/photo", () => {
  it("stores one clean, square 512 px JPEG and saves it as the member's photo", async () => {
    const response = await postProfilePhoto(upload());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.result).toBe("saved");
    const [photoId, data] = mocks.upload.mock.calls[0] as [string, Buffer];
    expect(body.src).toBe(`/api/profile/photo/${photoId}`);
    expect(await sharp(data).metadata()).toMatchObject({ format: "jpeg", width: 512, height: 512 });
    expect((await sharp(data).metadata()).exif).toBeUndefined();
    expect(data.includes(Buffer.from(SENTINEL))).toBe(false);
    expect(calls("set_profile_photo")).toEqual([["set_profile_photo", { p_photo_id: photoId, p_bytes: data.length }]]);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.drain).toHaveBeenCalled();
  });
  it("refuses another site, a signed-out visitor, a missing file and a file that isn't a picture", async () => {
    expect((await postProfilePhoto(upload(jpeg, { origin: "https://evil.example" }))).status).toBe(403);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await postProfilePhoto(upload())).status).toBe(401);
    expect(await (await postProfilePhoto(upload(null))).json()).toEqual({ error: "invalid", field: "photo" });
    const notPicture = await postProfilePhoto(upload(Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "latin1")));
    expect([notPicture.status, await notPicture.json()]).toEqual([400, { error: "unsupported_type" }]);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("is rate limited before any image work", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect((await postProfilePhoto(upload())).status).toBe(429);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("deletes the stored file when the database says no (not linked) or fails", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "not_linked" }, error: null });
    expect((await postProfilePhoto(upload())).status).toBe(403);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await postProfilePhoto(upload())).status).toBe(503);
    expect(mocks.remove).toHaveBeenCalledTimes(2);
    for (const [paths] of mocks.remove.mock.calls as [string[]][]) expect(paths[0]).toMatch(/^profiles\/[0-9a-f-]{36}\.jpg$/);
  });
  it("never logs the file", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await postProfilePhoto(upload());
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    await postProfilePhoto(upload());
    expect([...log.mock.calls, ...error.mock.calls]).toEqual([]);
    log.mockRestore(); error.mockRestore();
  });
});

describe("DELETE /api/profile/photo", () => {
  const del = (headers: Record<string, string> = { origin }) => new Request(`${origin}/api/profile/photo`, { method: "DELETE", headers });
  it("removes the member's photo and drains the delete queue", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "removed" }, error: null });
    const response = await removeProfilePhoto(del());
    expect([response.status, await response.json()]).toEqual([200, { result: "removed" }]);
    expect(mocks.drain).toHaveBeenCalled();
  });
  it("answers none when there was no photo, and refuses another site", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "none" }, error: null });
    expect(await (await removeProfilePhoto(del())).json()).toEqual({ result: "none" });
    expect((await removeProfilePhoto(del({ origin: "https://evil.example" }))).status).toBe(403);
  });
});

describe("GET /api/profile/photo/<id>", () => {
  const photoId = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
  const get = (id = photoId) => new Request(`${origin}/api/profile/photo/${id}`);
  it("streams the JPEG once the database says this viewer may see it", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ path: `profiles/${photoId}.jpg` }], error: null });
    mocks.download.mockResolvedValueOnce(new Uint8Array([0xff, 0xd8, 0xff]).buffer);
    const response = await serveProfilePhoto(get(), photoId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(mocks.download).toHaveBeenCalledWith(`profiles/${photoId}.jpg`);
  });
  it("is the same 404 for an unknown id, a bad id and a viewer who may not see it; 401 signed out", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    expect((await serveProfilePhoto(get(), photoId)).status).toBe(404);
    expect((await serveProfilePhoto(get("nope"), "nope")).status).toBe(404);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await serveProfilePhoto(get(), photoId)).status).toBe(401);
    expect(mocks.download).not.toHaveBeenCalled();
  });
});

describe("POST /api/profile/name", () => {
  it("passes the name to the database and answers with what now shows", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "saved", name: "Big Sam" }, error: null });
    const response = await postDisplayName(name({ name: "  Big   Sam " }));
    expect([response.status, await response.json()]).toEqual([200, { result: "saved", name: "Big Sam" }]);
    expect(calls("set_display_name")).toEqual([["set_display_name", { p_name: "  Big   Sam " }]]);
  });
  it("hands back the database's reason for a refused name", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "invalid", reason: "blocked" }, error: null });
    const response = await postDisplayName(name({ name: "anything" }));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", reason: "blocked" }]);
  });
  it("refuses a wrong shape, a very long string, another site and a signed-out visitor before the database", async () => {
    expect((await postDisplayName(name({ nickname: "Sam" }))).status).toBe(400);
    expect((await postDisplayName(name({ name: "x".repeat(200) }))).status).toBe(400);
    expect((await postDisplayName(name({ name: "Sam" }, { origin: "https://evil.example", "content-type": "application/json" }))).status).toBe(403);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await postDisplayName(name({ name: "Sam" }))).status).toBe(401);
    expect(calls("set_display_name")).toEqual([]);
  });
  it("not linked is 403, a database failure 503, too many changes 429", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "not_linked" }, error: null });
    expect((await postDisplayName(name({ name: "Sam" }))).status).toBe(403);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await postDisplayName(name({ name: "Sam" }))).status).toBe(503);
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await postDisplayName(name({ name: "Sam" }))).status).toBe(429);
  });
});
