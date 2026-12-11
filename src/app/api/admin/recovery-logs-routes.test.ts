import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecoveryLogRow } from "@/lib/admin/recovery-logs";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), recoveryLogs: vi.fn(), removeRecoveryLog: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: vi.fn() }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, recoveryLogs: mocks.recoveryLogs, removeRecoveryLog: mocks.removeRecoveryLog }),
}));
import { GET as feed } from "./recovery-logs/route";
import { POST as remove } from "./recovery-logs/remove/route";

// The sync's pull of members' own recovery logs and the dashboard's staff undo (contract with the sync, 10 Dec).
// Synthetic key, ids and member numbers. The database side is proved in PGlite (src/lib/recovery/recovery-db.test.ts).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const get = (query: string, authorization: string | null = `Bearer ${key}`, extra: Record<string, string> = {}) =>
  new Request(`https://rewards.example.test/api/admin/recovery-logs${query}`, { headers: { ...(authorization ? { authorization } : {}), ...extra } });
const post = (body: unknown, authorization = `Bearer ${key}`) => new Request("https://rewards.example.test/api/admin/recovery-logs/remove", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
});

// ---- A copy of the sync's checks (ahp-sync src/rewards/recovery.js validatePage, 10 Dec), so this side fails first if
// the answer drifts from what the sync accepts. Kept as written there; only typed.
class RecoveryError extends Error { constructor(public code: string) { super(code); } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEMBER = /^[A-Z0-9-]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const KEYS = ["createdAt", "day", "id", "member", "removedAt", "removedBy", "seq", "source"];
/* eslint-disable @typescript-eslint/no-explicit-any */
const isObj = (v: any) => v !== null && typeof v === "object" && !Array.isArray(v);
const realDay = (s: any) => { if (typeof s !== "string" || !DAY.test(s)) return false; const [y, m, d] = s.split("-").map(Number) as [number, number, number], dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; };
const goodTime = (s: any) => typeof s === "string" && ISO.test(s) && Number.isFinite(Date.parse(s));
const bad = () => new RecoveryError("bad_answer");
function validatePage(body: any, since: number, limit = 500) {
  if (!isObj(body) || Object.keys(body).sort().join(",") !== "logs,next,v" || body.v !== 1 || !Array.isArray(body.logs) || body.logs.length > limit) throw bad();
  if (!Number.isSafeInteger(body.next) || body.next < 0) throw bad();
  let last = since; const logs = [];
  for (const r of body.logs) {
    if (!isObj(r) || Object.keys(r).sort().join(",") !== KEYS.join(",")) throw bad();
    if (typeof r.id !== "string" || !UUID.test(r.id) || !Number.isSafeInteger(r.seq) || r.seq <= last) throw bad();
    if (typeof r.member !== "string" || !MEMBER.test(r.member) || !realDay(r.day) || (r.source !== "qr" && r.source !== "app") || !goodTime(r.createdAt)) throw bad();
    if (r.removedAt !== null && !goodTime(r.removedAt)) throw bad();
    if (r.removedBy !== null && r.removedBy !== "member" && r.removedBy !== "staff") throw bad();
    if ((r.removedAt === null) !== (r.removedBy === null)) throw bad();
    last = r.seq; logs.push({ id: r.id, seq: r.seq, member: r.member, day: r.day, source: r.source, createdAt: r.createdAt, removedAt: r.removedAt, removedBy: r.removedBy });
  }
  if (body.next !== last) throw bad();
  return { logs, next: body.next };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// Rows as PostgREST returns them (timestamps with microseconds and +00:00; bigint as a number).
const id = (n: number) => `a${String(n).padStart(7, "0")}-1111-4111-8111-111111111111`;
const stored = (n: number, o: Partial<RecoveryLogRow> = {}): RecoveryLogRow => ({
  id: id(n), seq: n, member: "ANON0001", day: "2026-12-09", source: "app", created_at: "2026-12-09T03:00:00.123456+00:00", removed_at: null, removed_by: null, ...o,
});
// A fake of the store's query: seq > since, by seq, at most limit.
const table = [stored(1, { source: "qr" }), stored(3, { member: "123456" }), stored(4, { removed_at: "2026-12-09T05:00:00+00:00", removed_by: "member" }), stored(7, { removed_at: "2026-12-09T06:30:00.5+00:00", removed_by: "staff", day: "2026-12-08", created_at: "2026-12-08T01:00:00+00:00" })];
const query = async (since: number, limit: number) => table.filter((r) => Number(r.seq) > since).slice(0, limit);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
  mocks.recoveryLogs.mockImplementation(query);
});

describe("GET /api/admin/recovery-logs", () => {
  it("answers exactly the contract's shape, which the sync's own checks accept", async () => {
    const response = await feed(get("?since=0&limit=500"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(() => validatePage(body, 0, 500)).not.toThrow();
    expect(body).toEqual({ v: 1, next: 7, logs: [
      { id: id(1), seq: 1, member: "ANON0001", day: "2026-12-09", source: "qr", createdAt: "2026-12-09T03:00:00.123Z", removedAt: null, removedBy: null },
      { id: id(3), seq: 3, member: "123456", day: "2026-12-09", source: "app", createdAt: "2026-12-09T03:00:00.123Z", removedAt: null, removedBy: null },
      { id: id(4), seq: 4, member: "ANON0001", day: "2026-12-09", source: "app", createdAt: "2026-12-09T03:00:00.123Z", removedAt: "2026-12-09T05:00:00.000Z", removedBy: "member" },
      { id: id(7), seq: 7, member: "ANON0001", day: "2026-12-08", source: "app", createdAt: "2026-12-08T01:00:00.000Z", removedAt: "2026-12-09T06:30:00.500Z", removedBy: "staff" },
    ] });
    expect(mocks.recoveryLogs).toHaveBeenCalledWith(0, 500);
  });
  it("pages by since and limit; next is the page's highest seq, or since when the page is empty", async () => {
    const page1 = await (await feed(get("?since=0&limit=2"))).json();
    expect(validatePage(page1, 0, 2).logs.map((l) => l.seq)).toEqual([1, 3]);
    expect(page1.next).toBe(3);
    const page2 = await (await feed(get(`?since=${page1.next}&limit=2`))).json();
    expect(validatePage(page2, 3, 2).logs.map((l) => l.seq)).toEqual([4, 7]);
    const page3 = await (await feed(get("?since=7&limit=2"))).json();
    expect(page3).toEqual({ v: 1, logs: [], next: 7 });
    expect(() => validatePage(page3, 7, 2)).not.toThrow();
    expect(await (await feed(get("?since=99"))).json()).toEqual({ v: 1, logs: [], next: 99 });
    // No limit: 500. Over 500: capped at 500.
    await feed(get("?since=5"));
    await feed(get("?since=5&limit=5000"));
    expect(mocks.recoveryLogs.mock.calls.slice(-2)).toEqual([[5, 500], [5, 500]]);
  });
  it("400 when since is missing or not a whole number, or the limit is bad; nothing is read", async () => {
    for (const q of ["", "?limit=10", "?since=", "?since=-1", "?since=1.5", "?since=abc", "?since=01", "?since=1e3", "?since=99999999999999999", "?since=0&limit=0", "?since=0&limit=-5", "?since=0&limit=x"]) {
      const response = await feed(get(q));
      expect([q, response.status, await response.json()]).toEqual([q, 400, { code: "invalid_query" }]);
    }
    expect(mocks.recoveryLogs).not.toHaveBeenCalled();
  });
  it("refuses without the key, with a wrong key, or from a browser (origin or cookie); GET only", async () => {
    expect((await feed(get("?since=0", null))).status).toBe(401);
    expect((await feed(get("?since=0", "Bearer wrong-key-wrong-key-wrong"))).status).toBe(401);
    expect((await feed(get("?since=0", `Bearer ${key}`, { origin: "https://rewards.example.test" }))).status).toBe(403);
    expect((await feed(get("?since=0", `Bearer ${key}`, { cookie: "a=b" }))).status).toBe(403);
    mocks.env.mockReturnValue({});
    expect((await feed(get("?since=0"))).status).toBe(503);
    expect(mocks.recoveryLogs).not.toHaveBeenCalled();
    const routes = await import("./recovery-logs/route");
    expect(Object.keys(routes).filter((name) => /^[A-Z]+$/.test(name))).toEqual(["GET"]);
  });
  it("503 when the database can't be read or holds a row the sync would refuse (never half a page)", async () => {
    mocks.recoveryLogs.mockRejectedValueOnce(new Error("down"));
    expect((await feed(get("?since=0"))).status).toBe(503);
    mocks.recoveryLogs.mockResolvedValueOnce([stored(2, { source: "door" })]);
    expect((await feed(get("?since=0"))).status).toBe(503);
    mocks.recoveryLogs.mockResolvedValueOnce([stored(3), stored(2)]);
    expect((await feed(get("?since=0"))).status).toBe(503);
    mocks.recoveryLogs.mockResolvedValueOnce([stored(2)]);
    expect((await feed(get("?since=2"))).status).toBe(503);
  });
});

describe("POST /api/admin/recovery-logs/remove", () => {
  it("removes the member's log for that day as staff, audited with the staff member", async () => {
    mocks.removeRecoveryLog.mockResolvedValue("removed");
    const response = await remove(post({ memberNumber: "anon0001", day: "2026-12-10", actor, requestId }));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "removed" }]);
    expect(mocks.removeRecoveryLog).toHaveBeenCalledWith("ANON0001", "2026-12-10");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "recovery_log.remove", null, { requestId, memberNumber: "ANON0001", day: "2026-12-10" });
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "recovery_log_remove", null, expect.any(String));
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { status: 200, body: { ok: true, state: "removed" } });
  });
  it("'none' when there is no live log (not audited); 404 not_found for an unknown member", async () => {
    mocks.removeRecoveryLog.mockResolvedValue("none");
    expect(await (await remove(post({ memberNumber: "ANON0001", day: "2026-12-10", actor, requestId }))).json()).toEqual({ ok: true, state: "none" });
    expect(mocks.audit).not.toHaveBeenCalled();
    mocks.removeRecoveryLog.mockResolvedValue("not_found");
    const missing = await remove(post({ memberNumber: "ANON9999", day: "2026-12-10", actor, requestId }));
    expect([missing.status, await missing.json()]).toEqual([404, { error: "not_found" }]);
  });
  it("the same requestId again gets the first answer, without doing it twice", async () => {
    mocks.claim.mockResolvedValue({ response: { status: 200, body: { ok: true, state: "removed" } } });
    const again = await remove(post({ memberNumber: "ANON0001", day: "2026-12-10", actor, requestId }));
    expect([again.status, await again.json()]).toEqual([200, { ok: true, state: "removed" }]);
    expect(mocks.removeRecoveryLog).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValue("pending");
    expect((await remove(post({ memberNumber: "ANON0001", day: "2026-12-10", actor, requestId }))).status).toBe(409);
  });
  it("400 for a bad body, 401 without the key, 503 (requestId freed) when the database fails", async () => {
    for (const body of [
      { memberNumber: "ANON0001", day: "2026-12-10", actor },
      { memberNumber: "ANON0001", day: "10/12/2026", actor, requestId },
      { memberNumber: "ANON0001", day: "2026-02-30", actor, requestId },
      { memberNumber: "ANON0001", day: "2026-13-01", actor, requestId },
      { memberNumber: "bad number!", day: "2026-12-10", actor, requestId },
      { memberNumber: "ANON0001", day: "2026-12-10", actor, requestId, extra: 1 },
      { memberNumber: "ANON0001", day: "2026-12-10", requestId },
    ]) expect((await remove(post(body))).status, JSON.stringify(body)).toBe(400);
    expect((await remove(post({ memberNumber: "ANON0001", day: "2026-12-10", actor, requestId }, "Bearer wrong"))).status).toBe(401);
    expect(mocks.removeRecoveryLog).not.toHaveBeenCalled();
    mocks.removeRecoveryLog.mockRejectedValue(new Error("down"));
    expect((await remove(post({ memberNumber: "ANON0001", day: "2026-12-10", actor, requestId }))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
});
