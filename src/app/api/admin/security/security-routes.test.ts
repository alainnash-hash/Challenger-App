import { beforeEach, describe, expect, it, vi } from "vitest";
import expected from "@/lib/security/expected-grants.json";
import { KNOWN_LEDGER_SOURCES } from "@/lib/security/known-sources";

// Security Watch Part A, design tests 6, 7 and 9 (route side): the signals and
// grants routes. The database is faked with the answer's real shape (ids as
// uuids, member numbers as ClubFit numbers); synthetic values only.
const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), rpc: vi.fn(), events: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: mocks.events, securityEventFailures: () => 2 }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
import { GET as signals } from "./signals/route";
import { GET as grants } from "./grants/route";

const securityKey = "fixture-security-key-not-real-0123456789ab";
const adminKey = "fixture-admin-key-not-real-0123456789abcdef";
const hashKey = "fixture-security-hash-key-0123456789abcdef";
const now = new Date();
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

function get(path: string, headers: Record<string, string> = {}) {
  return new Request(`https://rewards.example.test${path}`, { headers: { authorization: `Bearer ${securityKey}`, ...headers } });
}
const signalsAt = (since = ago(75 * 60 * 1000), headers: Record<string, string> = {}) =>
  signals(get(`/api/admin/security/signals?since=${encodeURIComponent(since)}`, headers));

// What security_signals() returns (the real shape, from the PGlite proof).
const answer = () => ({
  generatedAt: "2026-12-04T09:46:26.774+00:00", since: "2026-12-04T08:31:26.774+00:00", until: "2026-12-04T09:46:26.774+00:00", truncated: false,
  events: [{ at: "2026-12-04T09:40:00.000+00:00", kind: "code_wrong", subject: "e:0123456789ab", ipHash: "abcdefabcdef", country: "AU", detail: null }],
  kindCounts: [{ kind: "admin_401", stored: 10, dropped: 3 }, { kind: "code_wrong", stored: 1, dropped: 0 }],
  nullHashRows: 0,
  pointJumps: [{ memberNumber: "ASSE0001", points60m: 320, points24h: 640, rows24h: 4 }],
  claimBursts: [{ memberNumber: "1015", claims5m: 4, refused60m: 0 }],
  takeBacks: { today: 1, avg14d: 0.07, byStaffToday: [{ staffName: "Reception One", count: 1 }], repeatMembers: [{ memberNumber: "ASSE0002", count7d: 2 }] },
  ledgerSources: { unknown: [{ sourceType: "mystery", rows24h: 1 }], badSourceIds: 0 },
  cronRuns: [{ at: "2026-12-04T00:00:05.000+00:00", result: "ok", weeks: 1, membersPaid: 3, pointsPaid: 190, seasonPrizes: 0 }],
  prizeCheck: [{ weekStart: "2026-11-30", paid: 190, expected: 190, ok: true, issues: [] }],
  couldNot: [{ check: "supabase_direct_sign_in", why: "not_built" }],
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_SECURITY_KEY: securityKey, REWARDS_ADMIN_KEY: adminKey, REWARDS_SECURITY_HASH_KEY: hashKey });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockImplementation((fn: string) => ({
    abortSignal: async () => fn === "security_signals" ? { data: answer(), error: null } : { data: expected.report, error: null },
  }));
});

describe("GET /api/admin/security/signals", () => {
  it("answers the exact shape, no-store, with this instance's failed writes, and passes the known sources and the per-kind cap", async () => {
    const response = await signalsAt();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ...answer(), writeFailures: 2 });
    const [fn, args] = mocks.rpc.mock.calls[0]!;
    expect(fn).toBe("security_signals");
    expect(args.p_known).toEqual([...KNOWN_LEDGER_SOURCES]);
    expect(args.p_per_kind).toBe(125);
  });
  it("says so in couldNot when the hash key is missing, short, or the same as another secret (review M2, L1)", async () => {
    const envs: Record<string, string>[] = [{}, { REWARDS_SECURITY_HASH_KEY: "short" }, { REWARDS_SECURITY_HASH_KEY: adminKey }, { REWARDS_SECURITY_HASH_KEY: securityKey },
      { REWARDS_SECURITY_HASH_KEY: hashKey, SUPABASE_SECRET_KEY: hashKey }, { REWARDS_SECURITY_HASH_KEY: hashKey, CRON_SECRET: hashKey }];
    for (const env of envs) {
      mocks.env.mockReturnValue({ REWARDS_SECURITY_KEY: securityKey, REWARDS_ADMIN_KEY: adminKey, ...env });
      const body = await (await signalsAt()).json();
      expect(body.couldNot, JSON.stringify(Object.keys(env))).toEqual([...answer().couldNot, { check: "ip_hash", why: "no_hash_key" }]);
    }
  });
  it("treats a security key equal to the admin key as not set (review L1)", async () => {
    mocks.env.mockReturnValue({ REWARDS_SECURITY_KEY: adminKey, REWARDS_ADMIN_KEY: adminKey });
    expect((await signalsAt(undefined, { authorization: "Bearer " + adminKey })).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.events.mock.calls.map((call) => call[1])).toEqual(["security_not_configured"]);
  });
  it("records a security key not set yet as its own kind, not as the admin key missing (review L7)", async () => {
    mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: adminKey });
    expect((await signalsAt()).status).toBe(503);
    expect(mocks.events.mock.calls.map((call) => [call[1], call[2]])).toEqual([["security_not_configured", undefined]]);
  });
  it("is off without its key, and never accepts the admin key", async () => {
    mocks.env.mockReturnValueOnce({ REWARDS_ADMIN_KEY: adminKey });
    expect((await signalsAt()).status).toBe(503);
    expect((await signalsAt(undefined, { authorization: `Bearer ${adminKey}` })).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses no key, a wrong key, a key under 32 characters, a browser Origin or a Cookie", async () => {
    expect((await signals(new Request("https://rewards.example.test/api/admin/security/signals?since=x"))).status).toBe(401);
    expect((await signalsAt(undefined, { authorization: "Bearer wrong-key-0123456789abcdef0123456789" })).status).toBe(401);
    mocks.env.mockReturnValue({ REWARDS_SECURITY_KEY: "short-key" });
    expect((await signals(get("/api/admin/security/signals", { authorization: "Bearer short-key" }))).status).toBe(401);
    mocks.env.mockReturnValue({ REWARDS_SECURITY_KEY: securityKey });
    expect((await signalsAt(undefined, { origin: "https://rewards.example.test" })).status).toBe(403);
    expect((await signalsAt(undefined, { cookie: "sb-auth-token=x" })).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.events.mock.calls.map((call) => [call[1], call[2]])).toEqual([
      ["admin_401", { detail: "security" }], ["admin_401", { detail: "security" }], ["admin_401", { detail: "security" }],
      ["admin_server_only", { detail: "security" }], ["admin_server_only", { detail: "security" }],
    ]);
  });
  it("is rate limited on its own scope", async () => {
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await signalsAt()).status).toBe(429);
    expect(mocks.limit.mock.calls[0]![0]).toBe("security-api");
  });
  it("refuses a since older than 48 hours, in the future, or not a time", async () => {
    expect((await signalsAt(ago(48 * 60 * 60 * 1000 + 60_000))).status).toBe(400);
    expect((await signalsAt(new Date(now.getTime() + 60_000).toISOString())).status).toBe(400);
    expect((await signals(get("/api/admin/security/signals?since=yesterday"))).status).toBe(400);
    expect((await signals(get("/api/admin/security/signals"))).status).toBe(400);
    expect((await signalsAt(ago(47 * 60 * 60 * 1000))).status).toBe(200);
  });
  it("passes truncated through when the database hit the cap", async () => {
    // (truncated: some kind had more than 125 events; kindCounts still has its total.)
    mocks.rpc.mockImplementation(() => ({ abortSignal: async () => ({ data: { ...answer(), truncated: true }, error: null }) }));
    expect((await (await signalsAt()).json()).truncated).toBe(true);
  });
  it("refuses to send an answer with any extra key or a forbidden column (reason, details, review_note, email, raw address)", async () => {
    const leaks: Record<string, unknown>[] = [
      { ...answer(), reason: "x" },
      { ...answer(), events: [{ ...answer().events[0], email: "anon0001@example.test" }] },
      { ...answer(), events: [{ ...answer().events[0], ip: "203.0.113.7" }] },
      { ...answer(), events: [{ ...answer().events[0], ipHash: "203.0.113.7" }] },
      { ...answer(), events: [{ ...answer().events[0], subject: "anon0001@example.test" }] },
      { ...answer(), takeBacks: { ...answer().takeBacks, details: {} } },
      { ...answer(), pointJumps: [{ ...answer().pointJumps[0], reason: "Bonus mission" }] },
      { ...answer(), claimBursts: [{ ...answer().claimBursts[0], review_note: "x" }] },
      { ...answer(), pointJumps: [{ ...answer().pointJumps[0], sourceType: "bonus_mission" }] },
      { ...answer(), events: Array.from({ length: 2001 }, () => answer().events[0]) },
    ];
    for (const leak of leaks) {
      mocks.rpc.mockImplementation(() => ({ abortSignal: async () => ({ data: leak, error: null }) }));
      const response = await signalsAt();
      expect(response.status).toBe(503);
      expect(await response.text()).toBe(JSON.stringify({ error: "unavailable" }));
    }
  });
  it("answers 503 when the database fails or is slow", async () => {
    mocks.rpc.mockImplementation(() => ({ abortSignal: async () => ({ data: null, error: { message: "x" } }) }));
    expect((await signalsAt()).status).toBe(503);
    mocks.rpc.mockImplementation(() => ({ abortSignal: async () => { throw new Error("timeout"); } }));
    expect((await signalsAt()).status).toBe(503);
  });
});

describe("GET /api/admin/security/grants", () => {
  it("answers ok when the live catalogue matches what the migrations expect", async () => {
    const response = await grants(get("/api/admin/security/grants"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, counts: {}, differences: [], truncated: false, expectedFrom: expected.generatedFrom });
  });
  it("names the difference: an added grant, a removed policy, RLS off, a function made runnable by anon", async () => {
    const live = structuredClone(expected.report);
    live.grants.push("members|anon|select", "public.security_signals(timestamp with time zone,text[],integer)|anon|execute");
    live.policies = live.policies.slice(1);
    live.tables = live.tables.map((t) => (t.name === "points_ledger" ? { ...t, rls: false } : t));
    mocks.rpc.mockImplementation(() => ({ abortSignal: async () => ({ data: live, error: null }) }));
    const body = await (await grants(get("/api/admin/security/grants"))).json();
    expect(body.ok).toBe(false);
    expect(body.counts).toEqual({ rls_off: 1, grant_added: 2, policy_removed: 1 });
    expect(body.differences).toEqual(expect.arrayContaining([
      { kind: "rls_off", name: "points_ledger" },
      { kind: "grant_added", name: "members", role: "anon", privilege: "select" },
      { kind: "grant_added", name: "public.security_signals(timestamp with time zone,text[],integer)", role: "anon", privilege: "execute" },
      { kind: "policy_removed", name: expected.report.policies[0] },
    ]));
  });
  it("uses the same key and guard as signals", async () => {
    expect((await grants(get("/api/admin/security/grants", { authorization: `Bearer ${adminKey}` }))).status).toBe(401);
    expect((await grants(get("/api/admin/security/grants", { cookie: "x=1" }))).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("answers 503 for a report of the wrong shape", async () => {
    mocks.rpc.mockImplementation(() => ({ abortSignal: async () => ({ data: { tables: [], rows: [] }, error: null }) }));
    expect((await grants(get("/api/admin/security/grants"))).status).toBe(503);
  });
});
