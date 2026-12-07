import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), env: vi.fn(), read: vi.fn(), gate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("./list.server", () => ({ readBadges: mocks.read }));
// The BADGES gate is open here; "off" and "test" are tested in handlers-gate.test.ts.
vi.mock("@/lib/member/badges-flag.server", () => ({ badgesGate: mocks.gate }));
import { GET as listRoute } from "@/app/api/badges/route";
import { POST as seenRoute } from "@/app/api/badges/seen/route";

// Synthetic; Supabase and the loader are mocked (the database rules are proved in PGlite, outside the repo; the loader has its own tests).
const origin = "https://rewards.example.test";
const post = (body: unknown, headers: Record<string, string> = {}, raw?: string) =>
  new Request(`${origin}/api/badges/seen`, { method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: raw ?? JSON.stringify(body) });
const data = { best: null, newest: null, nextUp: ["first-post"], badges: [] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.env.mockReturnValue({ siteUrl: origin, emailEnabled: true });
  mocks.read.mockResolvedValue({ kind: "linked", data });
  mocks.gate.mockResolvedValue(null);
});

describe("GET /api/badges", () => {
  it("returns the member's badges, never cached, read through their own session", async () => {
    const response = await listRoute();
    expect([response.status, response.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect(await response.json()).toEqual(data);
    expect(mocks.limit).toHaveBeenCalledWith("member-badges", "user-1", 120, 60);
  });
  it("401 signed out (nothing read), 403 for an account that isn't a linked member, 429 and 503 from the limiter, 503 without detail otherwise", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await listRoute()).status).toBe(401);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.read.mockResolvedValue({ kind: "unlinked" });
    const unlinked = await listRoute();
    expect([unlinked.status, await unlinked.json()]).toEqual([403, { error: "not_linked" }]);
    mocks.limit.mockResolvedValue("limited");
    expect((await listRoute()).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await listRoute()).status).toBe(503);
    mocks.limit.mockResolvedValue("ok");
    mocks.read.mockResolvedValue({ kind: "unavailable" });
    const down = await listRoute();
    expect([down.status, JSON.stringify(await down.json())]).toEqual([503, '{"error":"unavailable"}']);
    mocks.read.mockRejectedValue(new Error("connection string secret"));
    expect(JSON.stringify(await (await listRoute()).json())).toBe('{"error":"unavailable"}');
  });
  it("needs no Origin (a page load): it is the member's own session, and it writes nothing", async () => {
    expect((await listRoute()).status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/badges/seen", () => {
  it("marks one seen through badge_mark_seen with their own session: 200 {result: seen}", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "seen" }, error: null });
    const response = await seenRoute(post({ badge: "streak-4" }));
    expect([response.status, await response.json()]).toEqual([200, { result: "seen" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("badge_mark_seen", { p_badge: "streak-4" });
    expect(mocks.limit).toHaveBeenCalledWith("member-action", "user-1", 30, 60);
  });
  it("maps the database's answers: not_earned 404, invalid 400, not_linked 403, anything else 503", async () => {
    const check = async (result: unknown) => { mocks.rpc.mockResolvedValue({ data: { result }, error: null }); const r = await seenRoute(post({ badge: "streak-4" })); return [r.status, await r.json()]; };
    expect(await check("not_earned")).toEqual([404, { error: "not_earned" }]);
    expect(await check("invalid")).toEqual([400, { error: "invalid", field: "badge" }]);
    expect(await check("not_linked")).toEqual([403, { error: "not_linked" }]);
    expect(await check("surprise")).toEqual([503, { error: "unavailable" }]);
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("x") });
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(503);
    mocks.rpc.mockResolvedValue({ data: { result: 5 }, error: null });
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(503);
    mocks.rpc.mockRejectedValue(new Error("boom"));
    expect(JSON.stringify(await (await seenRoute(post({ badge: "streak-4" }))).json())).toBe('{"error":"unavailable"}');
  });
  it.each([["no badge", {}], ["a badge that doesn't exist", { badge: "gold-star" }], ["a number", { badge: 4 }], ["an extra field", { badge: "streak-4", member: "x" }], ["a list", [1]]])(
    "400 for %s, without asking the database", async (_label, body) => {
      const response = await seenRoute(post(body));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("invalid");
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  it("400 for a body that isn't JSON", async () => {
    expect((await seenRoute(post(undefined, {}, "{nope"))).status).toBe(400);
    expect((await seenRoute(post(undefined, { "content-type": "application/x-www-form-urlencoded" }, "badge=streak-4"))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("403 for another site or no Origin (nothing else is checked), 401 signed out, 429 / 503 from the limiter, all without calling the database", async () => {
    expect((await seenRoute(post({ badge: "streak-4" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await seenRoute(new Request(`${origin}/api/badges/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ badge: "streak-4" }) }))).status).toBe(403);
    expect(mocks.getUser).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(401);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.limit.mockResolvedValue("limited");
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("fails closed when the site address isn't configured", async () => {
    mocks.env.mockImplementation(() => { throw new Error("missing"); });
    expect((await seenRoute(post({ badge: "streak-4" }))).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("writes nothing to the security events: no refusal or failure of a badge is reported anywhere", async () => {
    const source = (await import("node:fs")).readFileSync("src/lib/badges/handlers.ts", "utf8");
    expect(source).not.toMatch(/recordSecurityEvent|security\/events|createAdminClient|supabase\/admin/);
  });
});
