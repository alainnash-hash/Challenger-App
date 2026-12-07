import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), env: vi.fn(), gate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
// The BENCHMARKS switch has its own tests (benchmarks-flag.server.test.ts); here it is on, except where said.
vi.mock("@/lib/member/benchmarks-flag.server", () => ({ benchmarksGate: mocks.gate }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
import { GET as listRoute } from "@/app/api/benchmarks/route";
import { POST as recordRoute } from "@/app/api/benchmarks/record/route";
import { POST as exerciseRoute } from "@/app/api/benchmarks/exercise/route";
import { POST as shareRoute } from "@/app/api/benchmarks/share/route";
import { DELETE as deleteRoute } from "@/app/api/benchmarks/entry/[id]/route";

// Synthetic ids; Supabase is mocked (the database rules are proved in PGlite, outside the repo).
const origin = "https://rewards.example.test";
const exerciseId = "5c1e7a42-8b3d-4f60-9a21-3d4e5f6a7b8c";
const entryId = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const post = (path: string, body: unknown, headers: Record<string, string> = {}, raw?: string) =>
  new Request(`${origin}/api/benchmarks/${path}`, { method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: raw ?? JSON.stringify(body) });
const get = () => new Request(`${origin}/api/benchmarks`);
const del = (id = entryId, headers: Record<string, string> = { origin }) => new Request(`${origin}/api/benchmarks/entry/${id}`, { method: "DELETE", headers });
const params = (id = entryId) => ({ params: Promise.resolve({ id }) });
const answer = (data: unknown) => mocks.rpc.mockResolvedValue({ data, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.gate.mockResolvedValue(null);
  mocks.env.mockReturnValue({ siteUrl: "https://rewards.example.test", emailEnabled: true });
});

const retest = { baselineSeconds: 252, baselineSource: "challenge", week6Open: true, done: false, points: 50 };
const exercise = {
  id: exerciseId, slug: "back-squat", name: "Back squat", unit: "kg", better: "higher", custom: false, takesReps: true,
  first: { id: entryId, value: 100, reps: 5, recordedOn: "2026-12-07" }, latest: { id: entryId, value: 100, reps: 5, recordedOn: "2026-12-07" }, best: { id: entryId, value: 100, reps: 5, recordedOn: "2026-12-07" },
  entries: [{ id: entryId, value: 100, reps: 5, recordedOn: "2026-12-07", note: null, pb: false, shared: false, canShare: false }],
};

describe("GET /api/benchmarks", () => {
  it("returns the member's exercises, never cached, from their own session", async () => {
    answer({ result: "ok", exercises: [exercise], retest });
    const response = await listRoute(get());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ exercises: [exercise], retest });
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_list");
    expect(mocks.limit).toHaveBeenCalledWith("member-benchmarks", "user-1", 120, 60);
  });
  it("401 signed out, 403 for an account that is not a linked member, 429, and 503 without detail", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await listRoute(get())).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    answer({ result: "not_linked" });
    expect([(await listRoute(get())).status, await (await listRoute(get())).json()]).toEqual([403, { error: "not_linked" }]);
    mocks.limit.mockResolvedValue("limited");
    expect((await listRoute(get())).status).toBe(429);
    mocks.limit.mockResolvedValue("ok");
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("connection string secret") });
    const failed = await listRoute(get());
    expect(failed.status).toBe(503);
    expect(JSON.stringify(await failed.json())).toBe('{"error":"unavailable"}');
  });
  it("503 when the database answers something that is not the agreed shape (it is never passed on)", async () => {
    answer({ result: "ok", exercises: [{ ...exercise, extra: "x" }], retest });
    expect((await listRoute(get())).status).toBe(503);
    answer({ result: "ok", exercises: [{ ...exercise, unit: "miles" }], retest });
    expect((await listRoute(get())).status).toBe(503);
  });
  it("503 when the retest block is missing or is not the agreed shape (the app is never told a guess)", async () => {
    answer({ result: "ok", exercises: [exercise] });
    expect((await listRoute(get())).status).toBe(503);
    answer({ result: "ok", exercises: [exercise], retest: { ...retest, baselineSource: "guess" } });
    expect((await listRoute(get())).status).toBe(503);
    answer({ result: "ok", exercises: [exercise], retest: { ...retest, extra: 1 } });
    expect((await listRoute(get())).status).toBe(503);
    answer({ result: "ok", exercises: [exercise], retest: { ...retest, points: "50" } });
    expect((await listRoute(get())).status).toBe(503);
  });
  it("passes the no-season retest through: nulls, closed, and the points from the server", async () => {
    const quiet = { baselineSeconds: null, baselineSource: null, week6Open: false, done: false, points: 50 };
    answer({ result: "ok", exercises: [], retest: quiet });
    expect((await (await listRoute(get())).json()).retest).toEqual(quiet);
    answer({ result: "ok", exercises: [], retest: { ...quiet, points: 75 } });
    expect((await (await listRoute(get())).json()).retest.points).toBe(75);
  });
  it("503 without detail when the database call throws (the error text never reaches the member)", async () => {
    mocks.rpc.mockRejectedValue(new Error("connection string secret"));
    const response = await listRoute(get());
    expect([response.status, JSON.stringify(await response.json())]).toEqual([503, '{"error":"unavailable"}']);
  });
  it("needs no Origin (a page load), but still no other site's cookie tricks: it is the member's own session", async () => {
    answer({ result: "ok", exercises: [], retest });
    expect((await listRoute(get())).status).toBe(200);
  });
});

describe("POST /api/benchmarks/record", () => {
  const body = { exerciseId, value: 110, reps: 3, note: "  felt good  " };
  const recorded = { result: "recorded", pb: true, challenge: null, sideQuest: null, entry: { id: entryId, value: 110, reps: 3, recordedOn: "2026-12-07", note: "felt good" } };
  it("records: 200 with the entry, pb, challenge and sideQuest; sends the trimmed note and reps", async () => {
    answer(recorded);
    const response = await recordRoute(post("record", body));
    expect([response.status, await response.json()]).toEqual([200, { result: "recorded", entry: recorded.entry, pb: true, challenge: null, sideQuest: null }]);
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_record", { p_exercise: exerciseId, p_value: 110, p_reps: 3, p_note: "felt good" });
  });
  it("sends null for a missing reps field and a blank note", async () => {
    answer(recorded);
    await recordRoute(post("record", { exerciseId, value: 25, note: "   " }));
    expect(mocks.rpc).toHaveBeenLastCalledWith("benchmark_record", { p_exercise: exerciseId, p_value: 25, p_reps: null, p_note: null });
    await recordRoute(post("record", { exerciseId, value: 25, reps: null }));
    expect(mocks.rpc).toHaveBeenLastCalledWith("benchmark_record", { p_exercise: exerciseId, p_value: 25, p_reps: null, p_note: null });
  });
  it("passes the challenge and side quest outcomes through, and nothing else", async () => {
    answer({ ...recorded, challenge: "done", sideQuest: { result: "done", points: 50 }, secret: "x" });
    const done = await (await recordRoute(post("record", body))).json();
    expect([done.challenge, done.sideQuest, "secret" in done]).toEqual(["done", { result: "done", points: 50 }, false]);
    answer({ ...recorded, challenge: "already", sideQuest: "garbage" });
    const odd = await (await recordRoute(post("record", body))).json();
    expect([odd.challenge, odd.sideQuest]).toEqual(["already", null]);
    // The old string, a missing points, a wrong result, extra keys and text points are all dropped to null.
    for (const sideQuest of ["done", { result: "done" }, { result: "other", points: 50 }, { result: "done", points: 50, extra: 1 }, { result: "done", points: "50" }]) {
      answer({ ...recorded, sideQuest });
      expect((await (await recordRoute(post("record", body))).json()).sideQuest).toBeNull();
    }
    // The points are the server's number, not a constant here.
    answer({ ...recorded, sideQuest: { result: "done", points: 75 } });
    expect((await (await recordRoute(post("record", body))).json()).sideQuest).toEqual({ result: "done", points: 75 });
    answer({ ...recorded, challenge: "on_holiday" });
    expect((await (await recordRoute(post("record", body))).json()).challenge).toBeNull();
  });
  it("maps the database's refusals", async () => {
    const check = async (data: unknown) => { answer(data); const r = await recordRoute(post("record", body)); return [r.status, await r.json()]; };
    expect(await check({ result: "invalid", field: "reps" })).toEqual([400, { error: "invalid", field: "reps" }]);
    expect(await check({ result: "invalid" })).toEqual([400, { error: "invalid", field: "value" }]);
    expect(await check({ result: "not_found" })).toEqual([404, { error: "not_found" }]);
    expect(await check({ result: "limited" })).toEqual([429, { error: "limited" }]);
    expect(await check({ result: "not_linked" })).toEqual([403, { error: "not_linked" }]);
    expect(await check({ result: "not_current" })).toEqual([403, { error: "not_current" }]);
    expect(await check({ result: "surprise" })).toEqual([503, { error: "unavailable" }]);
  });
  it.each([
    ["no exercise", { value: 100 }, "exerciseId"], ["a non-uuid exercise", { exerciseId: "123", value: 100 }, "exerciseId"],
    ["no value", { exerciseId }, "value"], ["a text value", { exerciseId, value: "100" }, "value"], ["a note over 140 characters", { exerciseId, value: 100, note: "n".repeat(141) }, "note"],
    ["fractional reps", { exerciseId, value: 100, reps: 2.5 }, "reps"], ["an extra field", { exerciseId, value: 100, recordedOn: "2020-01-01" }, "body"],
  ])("400 for %s, naming the field, without calling the database", async (_label, input, field) => {
    const response = await recordRoute(post("record", input));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field }]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("400 for a body that is not JSON or is a form; no date can be sent (no backdating)", async () => {
    expect((await recordRoute(post("record", undefined, {}, "{nope"))).status).toBe(400);
    expect((await recordRoute(post("record", undefined, { "content-type": "application/x-www-form-urlencoded" }, "value=1"))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("403 for another site or no Origin, 401 signed out, 429 / 503 from the rate limit, without calling the database", async () => {
    expect((await recordRoute(post("record", body, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await recordRoute(new Request(`${origin}/api/benchmarks/record`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await recordRoute(post("record", body))).status).toBe(401);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.limit.mockResolvedValue("limited");
    expect((await recordRoute(post("record", body))).status).toBe(429);
    mocks.limit.mockResolvedValue("unavailable");
    expect((await recordRoute(post("record", body))).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith("member-action", "user-1", 30, 60);
  });
  it("503 without detail when the database throws", async () => {
    mocks.rpc.mockRejectedValue(new Error("boom"));
    const response = await recordRoute(post("record", body));
    expect([response.status, JSON.stringify(await response.json())]).toEqual([503, '{"error":"unavailable"}']);
  });
  it("fails closed when the site address is not configured: every write is 403 and nothing is called", async () => {
    mocks.env.mockImplementation(() => { throw new Error("missing"); });
    expect((await recordRoute(post("record", body))).status).toBe(403);
    expect((await exerciseRoute(post("exercise", { name: "Sled", unit: "kg", better: "higher" }))).status).toBe(403);
    expect((await shareRoute(post("share", { entryId }))).status).toBe(403);
    expect((await deleteRoute(del(), params())).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
  it("pb is true only when the database says exactly true", async () => {
    answer({ ...recorded, pb: "yes" });
    expect((await (await recordRoute(post("record", body))).json()).pb).toBe(false);
    answer({ ...recorded, pb: 1 });
    expect((await (await recordRoute(post("record", body))).json()).pb).toBe(false);
  });
});

describe("POST /api/benchmarks/exercise", () => {
  const body = { name: "  Sled push ", unit: "kg", better: "higher" };
  it("adds: 200 with the exercise in the list's shape", async () => {
    answer({ result: "added", exercise: { id: exerciseId, name: "Sled push", unit: "kg", better: "higher" } });
    const response = await exerciseRoute(post("exercise", body));
    expect([response.status, await response.json()]).toEqual([200, { result: "added", exercise: { id: exerciseId, slug: null, name: "Sled push", unit: "kg", better: "higher", custom: true, takesReps: true } }]);
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_add_exercise", { p_name: "Sled push", p_unit: "kg", p_better: "higher" });
  });
  it("a seconds or reps exercise takes no reps field", async () => {
    answer({ result: "added", exercise: { id: exerciseId, name: "Mile", unit: "seconds", better: "lower" } });
    expect((await (await exerciseRoute(post("exercise", { name: "Mile", unit: "seconds", better: "lower" }))).json()).exercise.takesReps).toBe(false);
  });
  it("maps limit and duplicate to 409, invalid to 400, limited to 429", async () => {
    const check = async (data: unknown) => { answer(data); const r = await exerciseRoute(post("exercise", body)); return [r.status, await r.json()]; };
    expect(await check({ result: "limit" })).toEqual([409, { error: "limit" }]);
    expect(await check({ result: "duplicate" })).toEqual([409, { error: "duplicate" }]);
    expect(await check({ result: "invalid" })).toEqual([400, { error: "invalid" }]);
    expect(await check({ result: "limited" })).toEqual([429, { error: "limited" }]);
    expect(await check({ result: "not_current" })).toEqual([403, { error: "not_current" }]);
  });
  it.each([["a blank name", { ...body, name: "  " }, "name"], ["a 41-character name", { ...body, name: "x".repeat(41) }, "name"], ["a bad unit", { ...body, unit: "miles" }, "unit"], ["a bad direction", { ...body, better: "up" }, "better"], ["an extra field", { ...body, slug: "x" }, "body"]])("400 for %s, without calling the database", async (_label, input, field) => {
    const response = await exerciseRoute(post("exercise", input));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field }]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("403 for another site", async () => {
    expect((await exerciseRoute(post("exercise", body, { origin: "https://evil.example" }))).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/benchmarks/share", () => {
  it("shares a personal best: 200 with the Community post id", async () => {
    answer({ result: "shared", id: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a" });
    const response = await shareRoute(post("share", { entryId }));
    expect([response.status, await response.json()]).toEqual([200, { result: "shared", postId: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_share", { p_entry: entryId });
  });
  it("maps already and not_an_improvement to 409, not_found to 404, limited to 429; a shared answer with no id is a 503", async () => {
    const check = async (data: unknown) => { answer(data); const r = await shareRoute(post("share", { entryId })); return [r.status, await r.json()]; };
    expect(await check({ result: "already" })).toEqual([409, { error: "already" }]);
    expect(await check({ result: "not_an_improvement" })).toEqual([409, { error: "not_an_improvement" }]);
    expect(await check({ result: "not_found" })).toEqual([404, { error: "not_found" }]);
    expect(await check({ result: "limited" })).toEqual([429, { error: "limited" }]);
    expect(await check({ result: "shared" })).toEqual([503, { error: "unavailable" }]);
  });
  it("400 for a bad or missing entry id or extra fields; 403 for another site; the body never carries the words (they are built in the database)", async () => {
    for (const input of [{}, { entryId: "nope" }, { entryId, body: "New PB: 999 kg" }]) expect((await shareRoute(post("share", input))).status).toBe(400);
    expect((await shareRoute(post("share", { entryId }, { origin: "https://evil.example" }))).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/benchmarks/entry/<id>", () => {
  it("deletes the member's own entry: 200", async () => {
    answer({ result: "deleted" });
    const response = await deleteRoute(del(), params());
    expect([response.status, await response.json()]).toEqual([200, { result: "deleted" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_delete_entry", { p_id: entryId });
  });
  it("404 for an entry that is not theirs or does not exist, and for a malformed id without calling the database", async () => {
    answer({ result: "not_found" });
    expect((await deleteRoute(del(), params())).status).toBe(404);
    mocks.rpc.mockClear();
    expect((await deleteRoute(del("nope"), params("nope"))).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("403 for another site or no Origin, 401 signed out, 403 not_linked", async () => {
    expect((await deleteRoute(del(entryId, { origin: "https://evil.example" }), params())).status).toBe(403);
    expect((await deleteRoute(del(entryId, {}), params())).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await deleteRoute(del(), params())).status).toBe(401);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    answer({ result: "not_linked" });
    expect((await deleteRoute(del(), params())).status).toBe(403);
  });
});

describe("while Benchmarks is dark", () => {
  it("every route answers 404 and nothing else runs", async () => {
    mocks.gate.mockResolvedValue(Response.json({ error: "not_found" }, { status: 404 }));
    const statuses = [
      (await listRoute(get())).status,
      (await recordRoute(post("record", { exerciseId, value: 100 }))).status,
      (await exerciseRoute(post("exercise", { name: "Front squat", unit: "kg", direction: "higher" }))).status,
      (await shareRoute(post("share", { entryId }))).status,
      (await deleteRoute(del(), params())).status,
    ];
    expect(statuses).toEqual([404, 404, 404, 404, 404]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
});
