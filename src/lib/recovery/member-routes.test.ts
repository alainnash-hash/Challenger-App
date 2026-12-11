// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), getClaims: vi.fn(), rpc: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser, getClaims: mocks.getClaims }, rpc: mocks.rpc }) }));
import { loadRecoveryToday, postRecoveryLog, postRecoveryUndo } from "./member";

// The member's own recovery log routes (migration 20261211010000). Supabase is mocked; the database's rules are proved
// in PGlite (recovery-db.test.ts). Synthetic ids only.
const origin = "https://rewards.example.test";
const req = (path: string, body: unknown, headers: Record<string, string> = { origin, "content-type": "application/json" }) =>
  new Request(`${origin}${path}`, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
const answer = async (response: Response) => [response.status, await response.json()];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
});

describe("POST /api/recovery/log", () => {
  it("logs with the member's own session and passes the points on", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "logged", day: "2026-12-11", points: 25 }, error: null });
    const response = await postRecoveryLog(req("/api/recovery/log", { source: "qr" }));
    expect(await answer(response)).toEqual([200, { result: "logged", points: 25 }]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("recovery_log_today", { p_source: "qr" });
    expect(mocks.limit).toHaveBeenCalledWith("member-action", "user-1", 30, 60);
  });
  it("already logged today: 200 already; not linked, no Recovery Room or staff: 403 with the reason", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "already", day: "2026-12-11" }, error: null });
    expect(await answer(await postRecoveryLog(req("/api/recovery/log", { source: "app" })))).toEqual([200, { result: "already" }]);
    for (const result of ["not_linked", "not_eligible", "staff"]) {
      mocks.rpc.mockResolvedValueOnce({ data: { result }, error: null });
      expect(await answer(await postRecoveryLog(req("/api/recovery/log", { source: "app" })))).toEqual([403, { error: result }]);
    }
  });
  it("refuses another site, a signed-out visitor, a bad body, and a flood; nothing reaches the database", async () => {
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }, { origin: "https://evil.example.test", "content-type": "application/json" }))).status).toBe(403);
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }, { "content-type": "application/json" }))).status).toBe(403);
    for (const body of [{ source: "door" }, { source: "app", member: "ANON0001" }, {}, undefined]) {
      expect((await postRecoveryLog(req("/api/recovery/log", body))).status, JSON.stringify(body)).toBe(400);
    }
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }))).status).toBe(429);
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("503 when the database fails or answers something unexpected", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: { result: "logged" }, error: null });
    expect((await postRecoveryLog(req("/api/recovery/log", { source: "app" }))).status).toBe(503);
  });
});

describe("POST /api/recovery/undo", () => {
  it("removes today's log, or says there was none", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "removed", points: -15 }, error: null });
    expect(await answer(await postRecoveryUndo(req("/api/recovery/undo", {})))).toEqual([200, { result: "removed" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("recovery_undo_today");
    mocks.rpc.mockResolvedValueOnce({ data: { result: "none" }, error: null });
    expect(await answer(await postRecoveryUndo(req("/api/recovery/undo", {})))).toEqual([200, { result: "none" }]);
    mocks.rpc.mockResolvedValueOnce({ data: { result: "not_linked" }, error: null });
    expect((await postRecoveryUndo(req("/api/recovery/undo", {}))).status).toBe(403);
    expect((await postRecoveryUndo(req("/api/recovery/undo", { day: "2026-12-10" }))).status).toBe(400);
  });
});

describe("loadRecoveryToday", () => {
  it("reads the state with the member's session; signed out and failures are told apart", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { state: "open", day: "2026-12-11" }, error: null });
    expect(await loadRecoveryToday()).toBe("open");
    expect(mocks.rpc).toHaveBeenCalledWith("my_recovery_today");
    mocks.rpc.mockResolvedValueOnce({ data: { state: "logged", day: "2026-12-11" }, error: null });
    expect(await loadRecoveryToday()).toBe("logged");
    mocks.rpc.mockResolvedValueOnce({ data: { state: "teleported" }, error: null });
    expect(await loadRecoveryToday()).toBe("unavailable");
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect(await loadRecoveryToday()).toBe("unavailable");
    mocks.getClaims.mockResolvedValueOnce({ data: null, error: { name: "AuthSessionMissingError" } });
    expect(await loadRecoveryToday()).toBe("signed_out");
    mocks.getClaims.mockResolvedValueOnce({ data: null, error: { name: "AuthRetryableFetchError", status: 503 } });
    expect(await loadRecoveryToday()).toBe("unavailable");
  });
});
