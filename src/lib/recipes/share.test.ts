import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
import { POST } from "@/app/api/recipes/share/route";

// Synthetic user; Supabase is mocked (the database function's rules are proved against
// the real migration in PGlite, outside the repo).
const origin = "https://rewards.example.test";
function post(body: unknown, headers: Record<string, string> = {}, raw?: string) {
  return new Request(`${origin}/api/recipes/share`, {
    method: "POST", headers: { origin, "content-type": "application/json", ...headers },
    body: raw ?? JSON.stringify(body),
  });
}
const slug = "dubai-choc-cream-of-rice";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockResolvedValue({ data: { result: "claimed", points: 10 }, error: null });
});

describe("POST /api/recipes/share", () => {
  it("claims: 200 with the result and the points, never cached", async () => {
    const response = await POST(post({ slug }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: "claimed", points: 10 });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("claim_recipe_share", { p_slug: slug });
  });
  it("already: 200 with result already and 0 points", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "already", points: 0 }, error: null });
    const response = await POST(post({ slug }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: "already", points: 0 });
  });
  it("401 when signed out, without calling the database", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await POST(post({ slug }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "signed_out" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u" } }, error: new Error("expired") });
    expect((await POST(post({ slug }))).status).toBe(401);
  });
  it("refuses another site's request, or one with no Origin", async () => {
    expect((await POST(post({ slug }, { origin: "https://evil.example" }))).status).toBe(403);
    const none = new Request(`${origin}/api/recipes/share`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug }) });
    expect((await POST(none)).status).toBe(403);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([
    ["no slug", {}], ["an empty slug", { slug: "" }], ["a slug with capitals", { slug: "Dubai-Choc" }], ["a slug with spaces", { slug: "dubai choc" }],
    ["a slug with SQL-ish text", { slug: "x'; drop table recipes;--" }], ["a 65-character slug", { slug: "a".repeat(65) }],
    ["a number", { slug: 5 }], ["an extra field", { slug, points: 999 }], ["an array", [slug]], ["null", null],
  ])("400 for %s, without calling the database", async (_label, body) => {
    const response = await POST(post(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("400 for a body that is not JSON, or sent as a form", async () => {
    expect((await POST(post(undefined, {}, "{nope"))).status).toBe(400);
    expect((await POST(post(undefined, { "content-type": "application/x-www-form-urlencoded" }, `slug=${slug}`))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("400 invalid when the database says the recipe is unknown or inactive", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "invalid" }, error: null });
    const response = await POST(post({ slug: "no-such-recipe" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid" });
  });
  it("maps the other database answers: not_linked / not_current 403, limited 429", async () => {
    const check = async (result: string) => {
      mocks.rpc.mockResolvedValue({ data: { result }, error: null });
      const response = await POST(post({ slug }));
      return [response.status, await response.json()];
    };
    expect(await check("not_linked")).toEqual([403, { error: "not_linked" }]);
    expect(await check("not_current")).toEqual([403, { error: "not_current" }]);
    expect(await check("limited")).toEqual([429, { error: "limited" }]);
  });
  it("the member rate limit: limited 429, unavailable 503, and the database is not called", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect((await POST(post({ slug }))).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await POST(post({ slug }))).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("503 without detail for a database error, an empty answer or an answer it does not know", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("connection string secret") });
    const failed = await POST(post({ slug }));
    expect(failed.status).toBe(503);
    expect(JSON.stringify(await failed.json())).toBe('{"error":"unavailable"}');
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect((await POST(post({ slug }))).status).toBe(503);
    mocks.rpc.mockResolvedValue({ data: { result: "surprise" }, error: null });
    expect((await POST(post({ slug }))).status).toBe(503);
    mocks.rpc.mockResolvedValue({ data: [{ result: "claimed" }], error: null });
    expect((await POST(post({ slug }))).status).toBe(503);
  });
  it("a claimed answer with odd points reports 0, not garbage", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "claimed", points: "lots" }, error: null });
    expect(await (await POST(post({ slug }))).json()).toEqual({ result: "claimed", points: 0 });
  });
  it("503 when getUser itself throws", async () => {
    mocks.getUser.mockRejectedValue(new Error("down"));
    expect((await POST(post({ slug }))).status).toBe(503);
  });
});
