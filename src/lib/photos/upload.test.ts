// @vitest-environment node
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), upload: vi.fn(), remove: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("./storage", () => ({ uploadPhotoFiles: mocks.upload, removePhotoFiles: mocks.remove }));
import { MAX_UPLOAD_BYTES } from "./limits";
import { postCommunityPhoto } from "./upload";

// Synthetic ids; Supabase and Storage are mocked, the photo pipeline is the real one (sharp).
const origin = "https://rewards.example.test";
const memberId = "5c1e7a42-8b3d-4f60-9a21-3d4e5f6a7b8c";
const missionId = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const SENTINEL = "SENTINEL-MAKE-9F3";
let jpeg: Buffer;
let gif: Buffer;

beforeAll(async () => {
  jpeg = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#c87832" } }).jpeg()
    .withExif({ IFD0: { Make: SENTINEL, ImageDescription: "SENTINEL-DESC-1" }, IFD3: { GPSLatitudeRef: "S", GPSDateStamp: "1999:09:09" } }).toBuffer();
  gif = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "latin1");
});

function request({ file = jpeg as Buffer | null, fields = {} as Record<string, string | undefined>, headers = {} as Record<string, string>, type = "image/jpeg" } = {}) {
  const form = new FormData();
  if (file) form.set("photo", new File([new Uint8Array(file)], "holiday-photo.jpg", { type }));
  const all: Record<string, string | undefined> = { body: "My Dubai choc cream of rice", consent: "1", ...fields };
  for (const [name, value] of Object.entries(all)) if (value !== undefined) form.set(name, value);
  return new Request(`${origin}/api/community/photo`, { method: "POST", headers: { origin, ...headers }, body: form });
}
const posted = { result: "posted", id: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", photo: { id: "ignored", state: "live" } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.upload.mockResolvedValue(true);
  mocks.remove.mockResolvedValue(true);
  mocks.rpc.mockImplementation(async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: posted, error: null });
});
const calls = (name: string) => mocks.rpc.mock.calls.filter(([fn]) => fn === name);

describe("POST /api/community/photo: a good upload", () => {
  it("re-encodes the photo, stores two clean JPEGs under the member's own folder, and posts it", async () => {
    const response = await postCommunityPhoto(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body).toMatchObject({ result: "posted", id: posted.id, photo: { alt: "My Dubai choc cream of rice", state: "live" } });
    expect(body.photo.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.photo.src).toBe(`/api/community/photo/${body.photo.id}`);
    expect(body.photo.thumbSrc).toBe(`/api/community/photo/${body.photo.id}?size=thumb`);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    const [uploadedMember, uploadedPhoto, files] = mocks.upload.mock.calls[0] as [string, string, { full: Buffer; thumb: Buffer }];
    expect([uploadedMember, uploadedPhoto]).toEqual([memberId, body.photo.id]);
    expect(mocks.remove).not.toHaveBeenCalled();
    // What is stored is what is proved clean: no planted metadata in either copy, and not the original's bytes.
    for (const stored of [files.full, files.thumb]) {
      const text = stored.toString("latin1");
      expect(text).not.toContain(SENTINEL);
      expect(text).not.toContain("SENTINEL-DESC-1");
      expect(text).not.toContain("1999:09:09");
      expect(text).not.toContain("Exif");
      expect(stored.equals(jpeg)).toBe(false);
      expect((await sharp(stored).metadata()).exif).toBeUndefined();
    }
    expect(jpeg.toString("latin1")).toContain(SENTINEL);
  });
  it("sends the database the words, the alt, the real size of the stored copy and the consent", async () => {
    await postCommunityPhoto(request({ fields: { alt: "  A bowl of cream of rice  ", mission: missionId } }));
    const [, args] = calls("community_post_photo")[0] as [string, Record<string, unknown>];
    const [, , files] = mocks.upload.mock.calls[0] as [string, string, { full: Buffer }];
    expect(args).toMatchObject({ p_body: "My Dubai choc cream of rice", p_mission: missionId, p_alt: "A bowl of cream of rice", p_confirmed: true, p_width: 800, p_height: 600 });
    expect(args.p_bytes).toBe(files.full.length);
    expect(args.p_photo_id).toBe(mocks.upload.mock.calls[0]![1]);
  });
  it("uses the words as the alt text when none is given, cut to 160 characters", async () => {
    await postCommunityPhoto(request({ fields: { body: "x".repeat(300) } }));
    expect((calls("community_post_photo")[0]![1] as { p_alt: string }).p_alt).toBe("x".repeat(160));
  });
  it("reports a held photo (approval-first mode) and a mission outcome", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: { ...posted, photo: { state: "held" }, mission: "done" }, error: null });
    const body = await (await postCommunityPhoto(request())).json();
    expect(body.photo.state).toBe("held");
    expect(body.mission).toBe("done");
  });
  it("takes the member from the session, never from the request (a 'member' field is ignored)", async () => {
    await postCommunityPhoto(request({ fields: { member: "00000000-0000-4000-8000-000000000000", member_id: "x" } }));
    expect(mocks.upload.mock.calls[0]![0]).toBe(memberId);
  });
});

describe("POST /api/community/photo: refusals before any work", () => {
  it.each([
    ["another site", { origin: "https://evil.example" }], ["no Origin header", { origin: "" }],
  ])("403 for %s", async (_label, headers) => {
    const form = new FormData(); form.set("body", "x");
    const bare = new Request(`${origin}/api/community/photo`, { method: "POST", headers: headers.origin ? headers : {}, body: form });
    expect((await postCommunityPhoto(bare)).status).toBe(403);
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
  it("401 when signed out, without touching the photo", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await postCommunityPhoto(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "signed_out" });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("413 when the request is declared bigger than 4 MB plus a little, before reading it", async () => {
    const response = await postCommunityPhoto(request({ headers: { "content-length": String(MAX_UPLOAD_BYTES + 200_000) } }));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "too_large" });
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it("413 for a file over 4 MB, even if the request looks small", async () => {
    const response = await postCommunityPhoto(request({ file: Buffer.concat([jpeg.subarray(0, 3), Buffer.alloc(MAX_UPLOAD_BYTES)]) }));
    expect(response.status).toBe(413);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("429 when rate limited and 503 when the limiter is down, before any decoding", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect((await postCommunityPhoto(request())).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await postCommunityPhoto(request())).status).toBe(503);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith("member-photo", "user-1", 6, 60);
  });
  it("403 not_linked for an account that is not a linked member", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "current_member_id" ? { data: null, error: null } : { data: posted, error: null });
    const response = await postCommunityPhoto(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "not_linked" });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it.each([
    ["no photo", { file: null }, "photo"],
    ["an empty photo", { file: Buffer.alloc(0) }, "photo"],
    ["no words", { fields: { body: undefined } }, "body"],
    ["blank words", { fields: { body: "   " } }, "body"],
    ["words over 500 characters", { fields: { body: "x".repeat(501) } }, "body"],
    ["alt over 160 characters", { fields: { alt: "x".repeat(161) } }, "alt"],
    ["a mission that is not an id", { fields: { mission: "not-a-uuid" } }, "mission"],
  ])("400 for %s, naming the field, storing nothing", async (_label, options, field) => {
    const response = await postCommunityPhoto(request(options as Parameters<typeof request>[0]));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid", field });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it.each([[undefined], ["0"], ["true"], ["yes"], [""]])("400 consent_required unless consent is exactly '1' (%s)", async (consent) => {
    const response = await postCommunityPhoto(request({ fields: { consent } }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "consent_required" });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("400 when the body is not a form", async () => {
    const response = await postCommunityPhoto(new Request(`${origin}/api/community/photo`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}" }));
    expect(response.status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

describe("POST /api/community/photo: what is wrong with the photo", () => {
  it("400 unsupported_type for a GIF (even named .jpg), HEIC with its reason, and a text file", async () => {
    const asJson = async (file: Buffer) => { const r = await postCommunityPhoto(request({ file })); return [r.status, await r.json()]; };
    expect(await asJson(gif)).toEqual([400, { error: "unsupported_type" }]);
    expect(await asJson(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(40)]))).toEqual([400, { error: "unsupported_type", reason: "heic" }]);
    expect(await asJson(Buffer.from("not a photo"))).toEqual([400, { error: "unsupported_type" }]);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("400 corrupt for a cut-off JPEG", async () => {
    const response = await postCommunityPhoto(request({ file: jpeg.subarray(0, 30) }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "corrupt" });
  });
});

describe("POST /api/community/photo: when something fails after the files are stored, the files are deleted", () => {
  const names = () => [`${memberId}/${mocks.upload.mock.calls[0]![1]}.jpg`, `${memberId}/${mocks.upload.mock.calls[0]![1]}-t.jpg`];
  it("503 and nothing sent to the database when the upload itself fails", async () => {
    mocks.upload.mockResolvedValue(false);
    expect((await postCommunityPhoto(request())).status).toBe(503);
    expect(calls("community_post_photo")).toHaveLength(0);
  });
  it.each([
    ["consent_required", 400, { error: "consent_required" }], ["invalid", 400, { error: "invalid", field: "body" }], ["limited", 429, { error: "limited" }],
    ["photo_limit", 409, { error: "photo_limit" }], ["not_linked", 403, { error: "not_linked" }], ["not_current", 403, { error: "not_current" }],
    ["no_file", 503, { error: "unavailable" }], ["surprise", 503, { error: "unavailable" }],
  ])("the database says %s → %i, and both files are deleted", async (result, status, expected) => {
    mocks.rpc.mockImplementation(async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: { result }, error: null });
    const response = await postCommunityPhoto(request());
    expect([response.status, await response.json()]).toEqual([status, expected]);
    expect(mocks.remove).toHaveBeenCalledWith(names());
  });
  it("a database error, an empty answer or a thrown error → 503 with no detail, files deleted", async () => {
    for (const behaviour of [
      async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: null, error: new Error("connection string secret") },
      async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: null, error: null },
      async (name: string) => { if (name === "current_member_id") return { data: memberId, error: null }; throw new Error("boom"); },
    ]) {
      mocks.remove.mockClear();
      mocks.upload.mockClear();
      mocks.rpc.mockImplementation(behaviour);
      const response = await postCommunityPhoto(request());
      expect(response.status).toBe(503);
      expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
      expect(mocks.remove).toHaveBeenCalledWith(names());
    }
  });
  it("a failed clean-up never turns into an error for the member", async () => {
    mocks.remove.mockRejectedValue(new Error("storage down"));
    mocks.rpc.mockImplementation(async (name: string) => name === "current_member_id" ? { data: memberId, error: null } : { data: { result: "limited" }, error: null });
    expect((await postCommunityPhoto(request())).status).toBe(429);
  });
});
