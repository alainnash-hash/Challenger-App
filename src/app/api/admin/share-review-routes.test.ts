import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), audit: vi.fn(),
  shareClaims: vi.fn(), shareNewCount: vi.fn(), reviewShare: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, audit: mocks.audit,
    shareClaims: mocks.shareClaims, shareNewCount: mocks.shareNewCount, reviewShare: mocks.reviewShare,
  }),
}));
import { GET as listShares } from "./survivor/shares/route";
import { POST as reviewShare } from "./survivor/shares/review/route";

// Synthetic key and ids; the database function is mocked (its rules are proved against
// the real migration in PGlite, outside the repo).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const body = { id, action: "reverse", note: "No tag on the story", actor, requestId };
const row = {
  id, memberNumber: "T-0001", weekStart: "2026-12-07", claimedAt: "2026-12-08T01:00:00.000Z", points: 10,
  reviewState: "new", reviewedAt: null, reviewedBy: null, reviewNote: null, kind: "story", recipeTitle: null,
};
const recipeRow = { ...row, id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", kind: "recipe", recipeTitle: "Dubai Choc Cream of Rice" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
});

describe("GET /api/admin/survivor/shares", () => {
  it("returns the badge count and the rows, newest first, with the defaults new / 50", async () => {
    mocks.shareNewCount.mockResolvedValue(3);
    mocks.shareClaims.mockResolvedValue([row]);
    const response = await listShares(call("/api/admin/survivor/shares"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ newCount: 3, rows: [row] });
    expect(mocks.shareClaims).toHaveBeenCalledWith("new", 50);
  });
  it("passes recipe shares through with their kind and title next to the unchanged story fields", async () => {
    mocks.shareNewCount.mockResolvedValue(2);
    mocks.shareClaims.mockResolvedValue([recipeRow, row]);
    const body = await (await listShares(call("/api/admin/survivor/shares?state=all"))).json();
    expect(body).toEqual({ newCount: 2, rows: [recipeRow, row] });
    expect(Object.keys(body.rows[1])).toEqual(["id", "memberNumber", "weekStart", "claimedAt", "points", "reviewState", "reviewedAt", "reviewedBy", "reviewNote", "kind", "recipeTitle"]);
  });
  it("passes state=all and a limit through, and caps the limit at 50", async () => {
    mocks.shareNewCount.mockResolvedValue(0);
    mocks.shareClaims.mockResolvedValue([]);
    await listShares(call("/api/admin/survivor/shares?state=all&limit=7"));
    expect(mocks.shareClaims).toHaveBeenLastCalledWith("all", 7);
    await listShares(call("/api/admin/survivor/shares?state=all&limit=500"));
    expect(mocks.shareClaims).toHaveBeenLastCalledWith("all", 50);
  });
  it("?count=1 answers only the count and reads no rows", async () => {
    mocks.shareNewCount.mockResolvedValue(4);
    const response = await listShares(call("/api/admin/survivor/shares?count=1&state=all"));
    expect(await response.json()).toEqual({ newCount: 4 });
    expect(mocks.shareClaims).not.toHaveBeenCalled();
  });
  it.each([
    ["?state=bogus", "state"],
    ["?limit=0", "limit"],
    ["?limit=abc", "limit"],
    ["?limit=1.5", "limit"],
    ["?count=2", "count"],
    ["?count=", "count"],
  ])("refuses %s with the field name", async (query, field) => {
    const response = await listShares(call(`/api/admin/survivor/shares${query}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid", field });
    expect(mocks.shareClaims).not.toHaveBeenCalled();
    expect(mocks.shareNewCount).not.toHaveBeenCalled();
  });
  it("is key-only: no key, wrong key, a browser Origin or a cookie never reach the database", async () => {
    expect((await listShares(new Request("https://rewards.example.test/api/admin/survivor/shares"))).status).toBe(401);
    expect((await listShares(call("/api/admin/survivor/shares", undefined, { authorization: "Bearer wrong" }))).status).toBe(401);
    expect((await listShares(call("/api/admin/survivor/shares", undefined, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect((await listShares(call("/api/admin/survivor/shares", undefined, { cookie: "sb=1" }))).status).toBe(403);
    expect(mocks.shareClaims).not.toHaveBeenCalled();
    expect(mocks.shareNewCount).not.toHaveBeenCalled();
  });
  it("503 when the key is not configured, and 503 without detail when the database fails", async () => {
    mocks.env.mockReturnValue({});
    expect((await listShares(call("/api/admin/survivor/shares"))).status).toBe(503);
    mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
    mocks.shareNewCount.mockRejectedValue(new Error("connection string secret"));
    const response = await listShares(call("/api/admin/survivor/shares"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});

describe("POST /api/admin/survivor/shares/review", () => {
  const done = { result: "ok", id, reviewState: "reversed", pointsReversed: 10 };
  it("reverses: 200 with the new state and the points taken back, actor name only", async () => {
    mocks.reviewShare.mockResolvedValue(done);
    const response = await reviewShare(call("/api/admin/survivor/shares/review", body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, id, reviewState: "reversed", pointsReversed: 10 });
    expect(mocks.reviewShare).toHaveBeenCalledWith({ id, action: "reverse", note: "No tag on the story", actor: "Reception One", requestId });
  });
  it("seen without a note sends a null note; a blank note counts as none", async () => {
    mocks.reviewShare.mockResolvedValue({ result: "ok", id, reviewState: "seen", pointsReversed: 0 });
    await reviewShare(call("/api/admin/survivor/shares/review", { id, action: "seen", actor, requestId }));
    expect(mocks.reviewShare).toHaveBeenLastCalledWith(expect.objectContaining({ action: "seen", note: null }));
    await reviewShare(call("/api/admin/survivor/shares/review", { ...body, action: "seen", note: "   " }));
    expect(mocks.reviewShare).toHaveBeenLastCalledWith(expect.objectContaining({ note: null }));
  });
  it("maps the database answers: already_reversed 409, not_found 404, conflict 409, in_progress 409", async () => {
    const check = async (result: string) => {
      mocks.reviewShare.mockResolvedValue({ result, pointsReversed: 0 });
      const response = await reviewShare(call("/api/admin/survivor/shares/review", body));
      return [response.status, await response.json()];
    };
    expect(await check("already_reversed")).toEqual([409, { error: "already_reversed" }]);
    expect(await check("not_found")).toEqual([404, { error: "not_found" }]);
    expect(await check("request_id_conflict")).toEqual([409, { error: "request_id_conflict" }]);
    expect(await check("in_progress")).toEqual([409, { error: "in_progress" }]);
    expect(await check("invalid")).toEqual([400, { error: "invalid", field: "body" }]);
  });
  it("an answer it does not know becomes 503, never a success", async () => {
    mocks.reviewShare.mockResolvedValue({ result: "surprise", pointsReversed: 0 });
    expect((await reviewShare(call("/api/admin/survivor/shares/review", body))).status).toBe(503);
    mocks.reviewShare.mockResolvedValue({ result: "unavailable", pointsReversed: 0 });
    expect((await reviewShare(call("/api/admin/survivor/shares/review", body))).status).toBe(503);
  });
  it("claims the requestId in the database function, not in a separate step (so no claim can be left half-done)", async () => {
    mocks.reviewShare.mockResolvedValue(done);
    await reviewShare(call("/api/admin/survivor/shares/review", body));
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each([
    ["a non-uuid id", { ...body, id: "123" }, "id"],
    ["an unknown action", { ...body, action: "delete" }, "action"],
    ["no action", { ...body, action: undefined }, "action"],
    ["a 201-character note", { ...body, note: "n".repeat(201) }, "note"],
    ["a blank actor name", { ...body, actor: { ...actor, name: "  " } }, "actor.name"],
    ["a non-uuid staff id", { ...body, actor: { ...actor, staffId: "x" } }, "actor.staffId"],
    ["no requestId", { ...body, requestId: undefined }, "requestId"],
    ["a non-uuid requestId", { ...body, requestId: "abc" }, "requestId"],
    ["an extra field", { ...body, points: 999 }, "body"],
  ])("400 for %s, naming the field", async (_label, input, field) => {
    const response = await reviewShare(call("/api/admin/survivor/shares/review", input));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid", field });
    expect(mocks.reviewShare).not.toHaveBeenCalled();
  });
  it("400 for no body or a body that is not JSON", async () => {
    const plain = new Request("https://rewards.example.test/api/admin/survivor/shares/review", {
      method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "text/plain" }, body: "hi",
    });
    expect((await reviewShare(plain)).status).toBe(400);
    const broken = new Request("https://rewards.example.test/api/admin/survivor/shares/review", {
      method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: "{nope",
    });
    expect((await reviewShare(broken)).status).toBe(400);
    expect(mocks.reviewShare).not.toHaveBeenCalled();
  });
  it("is key-only", async () => {
    expect((await reviewShare(new Request("https://rewards.example.test/api/admin/survivor/shares/review", { method: "POST" }))).status).toBe(401);
    expect((await reviewShare(call("/api/admin/survivor/shares/review", body, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect((await reviewShare(call("/api/admin/survivor/shares/review", body, { cookie: "sb=1" }))).status).toBe(403);
    mocks.limit.mockResolvedValue("limited");
    expect((await reviewShare(call("/api/admin/survivor/shares/review", body))).status).toBe(429);
    expect(mocks.reviewShare).not.toHaveBeenCalled();
  });
  it("503 without detail when the database fails", async () => {
    mocks.reviewShare.mockRejectedValue(new Error("password=hunter2"));
    const response = await reviewShare(call("/api/admin/survivor/shares/review", body));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});
