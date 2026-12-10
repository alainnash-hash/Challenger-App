import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  snapshot: vi.fn(), photoPath: vi.fn(), download: vi.fn(), list: vi.fn(), save: vi.fn(), remove: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/photos/storage", () => ({ downloadPhotoFile: mocks.download }));
vi.mock("@/lib/admin/store", () => ({ adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit }) }));
vi.mock("@/lib/tv/server", async (original) => ({
  ...(await original<typeof import("@/lib/tv/server")>()),
  tvStore: () => ({ timeZone: async () => "Australia/Melbourne", snapshot: mocks.snapshot, photoPath: mocks.photoPath,
    listAnnouncements: mocks.list, saveAnnouncement: mocks.save, deleteAnnouncement: mocks.remove }),
}));

import { GET as tv } from "./route";
import { GET as photo } from "./photo/[id]/route";
import { DELETE as deleteAnnouncement, GET as listAnnouncements, POST as saveAnnouncement } from "../admin/tv/announcements/route";

// Synthetic keys and ids; everything below the routes is mocked.
const tvKey = "fixture-tv-display-key-not-real-0123456789";
const adminKey = "fixture-admin-key-not-real-0123456789abcdef";
const photoId = "7d3b1a8e-1111-4c2a-9a55-1234567890ab";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const tvCall = (path: string, key?: string) => new Request(`https://rewards.example.test${path}`, { headers: key ? { "x-tv-key": key } : {} });
const adminCall = (method: string, body?: unknown) => new Request("https://rewards.example.test/api/admin/tv/announcements", {
  method, headers: { authorization: `Bearer ${adminKey}`, ...(body ? { "content-type": "application/json" } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const empty = { today: "2026-12-10", goal: null, checkins_today: null, season: null, week: [], standings: [], all_time: [], wins: [],
  birthdays: [], challenge: null, announcements: [] };
const party = { title: "Asset Christmas Party", body: "RSVP so we know you're coming.", dateLine: "Sat 12 Dec · Swing & Serve",
  image: "/tv/christmas-rsvp-qr.png", imageLabel: "RSVP here", startsAt: "2026-12-10T00:00:00+11:00", endsAt: "2026-12-13T00:00:00+11:00" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.mockReturnValue({ TV_DISPLAY_KEY: tvKey, REWARDS_ADMIN_KEY: adminKey });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.snapshot.mockResolvedValue({ ...empty, birthdays: [{ first: "Ruby", lastInitial: "S" }] });
});

describe("GET /api/tv", () => {
  it("answers the scenes for the TV's key, never cached or indexed", async () => {
    const response = await tv(tvCall("/api/tv", tvKey));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    const body = await response.json();
    expect(body.scenes.map((s: { name: string }) => s.name)).toEqual(["Birthdays"]);
    expect(mocks.snapshot).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.any(String));
  });
  it("shows nothing without the key, with a wrong one, or when no key is set (a short key counts as none)", async () => {
    for (const key of [undefined, "wrong", tvKey.slice(0, -1)]) expect((await tv(tvCall("/api/tv", key))).status).toBe(404);
    mocks.env.mockReturnValue({ TV_DISPLAY_KEY: "too-short" });
    expect((await tv(tvCall("/api/tv", "too-short"))).status).toBe(404);
    mocks.env.mockReturnValue({});
    expect((await tv(tvCall("/api/tv", tvKey))).status).toBe(404);
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });
  it("answers 503 when the database is down or answers something unexpected", async () => {
    mocks.snapshot.mockRejectedValueOnce(new Error("down"));
    expect((await tv(tvCall("/api/tv", tvKey))).status).toBe(503);
    mocks.snapshot.mockResolvedValueOnce({ ...empty, week: [{ place: 1, name: "Sam", sessions: 1, points: 1, photo: "../x" }] });
    expect((await tv(tvCall("/api/tv", tvKey))).status).toBe(503);
  });
});

describe("GET /api/tv/photo/:id", () => {
  const params = (id = photoId) => ({ params: Promise.resolve({ id }) });
  it("serves a face the TV may show", async () => {
    mocks.photoPath.mockResolvedValue("a/b.jpg");
    mocks.download.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    const response = await photo(tvCall(`/api/tv/photo/${photoId}`, tvKey), params());
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(mocks.photoPath).toHaveBeenCalledWith(photoId);
  });
  it("404s without the key, for a bad id, or for a member the TV may not show", async () => {
    mocks.photoPath.mockResolvedValue(null);
    expect((await photo(tvCall(`/api/tv/photo/${photoId}`), params())).status).toBe(404);
    expect((await photo(tvCall("/api/tv/photo/x", tvKey), params("x"))).status).toBe(404);
    expect((await photo(tvCall(`/api/tv/photo/${photoId}`, tvKey), params())).status).toBe(404);
    expect(mocks.download).not.toHaveBeenCalled();
  });
});

describe("/api/admin/tv/announcements", () => {
  it("needs the admin key", async () => {
    const response = await listAnnouncements(new Request("https://rewards.example.test/api/admin/tv/announcements"));
    expect(response.status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("lists them", async () => {
    mocks.list.mockResolvedValue([{ id: "a1" }]);
    expect(await (await listAnnouncements(adminCall("GET"))).json()).toEqual({ v: 1, announcements: [{ id: "a1" }] });
  });
  it("creates one, filling the defaults, and audits it", async () => {
    mocks.save.mockResolvedValue({ id: "a1", title: party.title });
    const response = await saveAnnouncement(adminCall("POST", { ...party, actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, announcement: { id: "a1", title: party.title } }]);
    expect(mocks.save).toHaveBeenCalledWith(null, { ...party, sortOrder: 0 });
    expect(mocks.audit).toHaveBeenCalledWith(actor, "tv.announcement_create", null, expect.objectContaining({ id: "a1" }));
  });
  it("refuses an image from anywhere but the app's /tv/ pictures, an end before the start, and unknown fields", async () => {
    for (const bad of [{ ...party, image: "https://evil.example/x.png" }, { ...party, endsAt: party.startsAt }, { ...party, sneaky: 1 }]) {
      expect((await saveAnnouncement(adminCall("POST", { ...bad, actor, requestId }))).status).toBe(400);
    }
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("edits and deletes by id; a missing one is 404", async () => {
    const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
    mocks.save.mockResolvedValue(null);
    expect((await saveAnnouncement(adminCall("POST", { ...party, id, actor, requestId }))).status).toBe(404);
    mocks.remove.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await deleteAnnouncement(adminCall("DELETE", { id, actor, requestId }))).status).toBe(200);
    expect((await deleteAnnouncement(adminCall("DELETE", { id, actor, requestId: "1e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" }))).status).toBe(404);
  });
});
