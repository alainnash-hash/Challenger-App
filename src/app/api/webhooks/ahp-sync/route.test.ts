import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), single: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
// Security Watch events are proved in src/lib/security/writers.test.ts.
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: () => undefined }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.9", takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ single: mocks.single }) }), rpc: mocks.rpc }),
}));
import { POST } from "./route";

// Synthetic secret and member numbers; Supabase is mocked.
const secret = "fixture-webhook-secret-not-real-0123456789";
const event = { event_id: "att:ASSE0001:2026-12-10:ab12", seq: 7, type: "attendance.day", member: "ASSE0001", date: "2026-12-10", kinds: ["gym", "recovery"] };

function signed(body: string, { time = Math.floor(Date.now() / 1000), key = secret } = {}) {
  const signature = createHmac("sha256", key).update(`${time}.${body}`).digest("hex");
  return new Request("https://rewards.example.test/api/webhooks/ahp-sync", {
    method: "POST", body, headers: { "content-type": "application/json", "x-ahp-time": String(time), "x-ahp-signature": signature },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ AHP_SYNC_WEBHOOK_SECRET: secret });
  mocks.limit.mockResolvedValue("ok");
  mocks.single.mockResolvedValue({ data: { points_checkin: 10, points_recovery: 15, points_start_date: "2026-12-08" }, error: null });
  mocks.rpc.mockResolvedValue({ data: { applied: 2, duplicate: 0, stale: 0, unknown: 0, unknown_ids: [] }, error: null });
});

const change = {
  event_id: "mem:ASSE0001:0123456789ab", seq: 41, type: "membership.changed", member: "ASSE0001",
  status: "Suspended", current: false, memberClass: "customer", planKind: "membership",
  recoveryAccess: true, classAccess: null, includedSessionsPerWeek: 0, asOf: "2026-12-04T02:00:00.000Z",
};

describe("membership changes on the same webhook", () => {
  it("applies a change with the snapshot linking would build, and no plan details", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 1, duplicate: 0, stale: 0, unknown: 0, unknown_ids: [] }, error: null });
    const response = await POST(signed(JSON.stringify({ events: [change] })));
    expect(await response.json()).toEqual({ accepted: 1, retry: [] });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("apply_membership_changes", { p_events: [{
      event_id: change.event_id, member: "ASSE0001", seq: 41, membership_type: "membership",
      entitlements: { current: false, recovery_access: true, class_access: false, included_coaching_per_week: 0, plan_kind: "membership", member_class: "customer", as_of: change.asOf },
    }] });
    expect(mocks.single).not.toHaveBeenCalled();
  });
  it("settles a mixed batch: days and changes counted together, unknown members of either handed back", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { applied: 1, duplicate: 0, stale: 0, unknown: 1, unknown_ids: ["att:9999:2026-12-10:aa"] }, error: null })
      .mockResolvedValueOnce({ data: { applied: 0, duplicate: 1, stale: 1, unknown: 1, unknown_ids: ["mem:9999:bb"] }, error: null });
    const response = await POST(signed(JSON.stringify({ events: [event, change] })));
    expect(await response.json()).toEqual({ accepted: 3, retry: ["att:9999:2026-12-10:aa", "mem:9999:bb"] });
    expect(mocks.rpc.mock.calls.map((call) => call[0])).toEqual(["apply_attendance_days", "apply_membership_changes"]);
  });
  it("asks for the whole batch again if the membership part fails", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { applied: 1, duplicate: 0, stale: 0, unknown: 0, unknown_ids: [] }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await POST(signed(JSON.stringify({ events: [event, change] })))).status).toBe(503);
  });
  it("refuses a batch carrying plan names or prices", async () => {
    expect((await POST(signed(JSON.stringify({ events: [{ ...change, plan: "Gold" }] })))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

// The gym's month total: aggregate only, in a request of its own.
const total = { event_id: "gym.month_total:2026-12-01:2026-12-08", type: "gym.month_total", month: "2026-12-01", memberDays: 812, asOf: "2026-12-08" };
describe("gym month total on the same webhook", () => {
  beforeEach(() => {
    mocks.rpc.mockResolvedValue({ data: { applied: 1, duplicate: 0, stale: 0, rejected: 0 }, error: null });
  });
  it("stores the count through apply_gym_month_totals with the suffix as its order, and asks nothing else", async () => {
    const response = await POST(signed(JSON.stringify({ events: [total] })));
    expect([response.status, await response.json()]).toEqual([200, { accepted: 1, retry: [] }]);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("apply_gym_month_totals", { p_events: [{
      event_id: total.event_id, month: "2026-12-01", as_of: "2026-12-08", member_days: 812, seq: 1,
    }] });
    expect(mocks.single).not.toHaveBeenCalled();
  });
  it("sends a re-send's suffix as its seq, and several events in one call", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 2, duplicate: 0, stale: 0, rejected: 0 }, error: null });
    const resend = { ...total, event_id: `${total.event_id}:3`, memberDays: 830 };
    const final = { event_id: "gym.month_total:2026-11-01:2026-11-30", type: "gym.month_total", month: "2026-11-01", memberDays: 1900, asOf: "2026-11-30" };
    const response = await POST(signed(JSON.stringify({ events: [resend, final] })));
    expect(await response.json()).toEqual({ accepted: 2, retry: [] });
    const sent = (mocks.rpc.mock.calls[0]![1] as { p_events: { seq: number; member_days: number }[] }).p_events;
    expect(sent.map((item) => [item.seq, item.member_days])).toEqual([[3, 830], [1, 1900]]);
  });
  it("counts held and older counts as accepted (nothing to retry: there is no member to be unknown)", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 0, duplicate: 1, stale: 1, rejected: 0 }, error: null });
    expect(await (await POST(signed(JSON.stringify({ events: [total, { ...total, event_id: "gym.month_total:2026-12-01:2026-12-08:2" }] })))).json()).toEqual({ accepted: 2, retry: [] });
  });
  it("answers 400 when the database refuses a count as impossible (a day after tomorrow), without retrying it", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 0, duplicate: 0, stale: 0, rejected: 1 }, error: null });
    const response = await POST(signed(JSON.stringify({ events: [total] })));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid" }]);
  });
  it("answers 503 (the row stays queued and is retried) when the database is down or answers nonsense", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await POST(signed(JSON.stringify({ events: [total] })))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await POST(signed(JSON.stringify({ events: [total] })))).status).toBe(503);
  });
  it("refuses a malformed total (400) without touching the database: a member, a wrong month, a mismatching id, a bad count", async () => {
    for (const bad of [{ ...total, member: "ASSE0001" }, { ...total, month: "2026-12-02" }, { ...total, event_id: "gym.month_total:2026-12-01:2026-12-09" },
      { ...total, memberDays: -5 }, { ...total, memberDays: 1.5 }, { ...total, asOf: "2027-01-02" }, { ...total, type: "gym.month_totals" }]) {
      expect((await POST(signed(JSON.stringify({ events: [bad] })))).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("needs the signature like every other event", async () => {
    const unsigned = new Request("https://rewards.example.test/api/webhooks/ahp-sync", { method: "POST", body: JSON.stringify({ events: [total] }), headers: { "content-type": "application/json" } });
    expect((await POST(unsigned)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("ahp-sync check-in webhook", () => {
  it("counts held events as accepted and hands back events for members it doesn't know", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 1, duplicate: 1, stale: 1, unknown: 1, unknown_ids: ["att:9999:2026-12-10:aa"] }, error: null });
    const response = await POST(signed(JSON.stringify({ events: [event] })));
    expect(await response.json()).toEqual({ accepted: 3, retry: ["att:9999:2026-12-10:aa"] });
  });
  it("checks the signature before touching the rate limiter", async () => {
    const unsigned = new Request("https://rewards.example.test/api/webhooks/ahp-sync", { method: "POST", body: JSON.stringify({ events: [event] }) });
    expect((await POST(unsigned)).status).toBe(401);
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it("applies signed days with the points each is worth", async () => {
    const response = await POST(signed(JSON.stringify({ events: [event, { ...event, event_id: "x:1", date: "2026-12-01", kinds: ["gym"] }] })));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("apply_attendance_days", { p_events: [
      { event_id: event.event_id, member: "ASSE0001", date: "2026-12-10", kinds: ["gym", "recovery"], seq: 7, points: 25 },
      // Before the points start date: counts for streaks, worth nothing.
      { event_id: "x:1", member: "ASSE0001", date: "2026-12-01", kinds: ["gym"], seq: 7, points: 0 },
    ] });
  });
  it("refuses unsigned, re-signed, old or altered requests without writing", async () => {
    const body = JSON.stringify({ events: [event] });
    const unsigned = new Request("https://rewards.example.test/api/webhooks/ahp-sync", { method: "POST", body });
    expect((await POST(unsigned)).status).toBe(401);
    expect((await POST(signed(body, { key: "another-secret-entirely-0123456789" }))).status).toBe(401);
    expect((await POST(signed(body, { time: Math.floor(Date.now() / 1000) - 600 }))).status).toBe(401);
    const altered = signed(body);
    const tampered = new Request(altered, { body: body.replace("ASSE0001", "ASSE0002") });
    expect((await POST(tampered)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses malformed events, even when signed", async () => {
    expect((await POST(signed(JSON.stringify({ events: [{ ...event, kinds: ["physio-notes"] }] })))).status).toBe(400);
    expect((await POST(signed("not json")))).toHaveProperty("status", 400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("is off until the secret is set, and fails closed when limits or the database are unavailable", async () => {
    const body = JSON.stringify({ events: [event] });
    mocks.env.mockReturnValueOnce({});
    expect((await POST(signed(body))).status).toBe(503);
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await POST(signed(body))).status).toBe(429);
    mocks.limit.mockResolvedValueOnce("unavailable");
    expect((await POST(signed(body))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await POST(signed(body))).status).toBe(503);
  });
  it("refuses bodies over 256 KB", async () => {
    expect((await POST(signed("x".repeat(256 * 1024 + 1)))).status).toBe(413);
  });
});

// The gym wall TV (shapes agreed with Wanda, 10 Dec): today's count on the month total, and the daily tv.today.
const tvDay = { event_id: "tv.today:2026-12-10", type: "tv.today", date: "2026-12-10",
  birthdays: [{ first: "Ruby", lastInitial: "S" }, { first: "Cher", lastInitial: "" }], allTime: [{ memberNumber: "ANON1", visits: 612 }] };
describe("the wall TV's numbers on the same webhook", () => {
  beforeEach(() => {
    mocks.rpc.mockResolvedValue({ data: { applied: 1, duplicate: 0, stale: 0, rejected: 0 }, error: null });
  });
  it("passes today's count on with the month total; an event without it stays as it was", async () => {
    expect((await POST(signed(JSON.stringify({ events: [{ ...total, today: 42 }] })))).status).toBe(200);
    expect((mocks.rpc.mock.calls[0]![1] as { p_events: { today?: number }[] }).p_events[0]!.today).toBe(42);
    expect((await POST(signed(JSON.stringify({ events: [total] })))).status).toBe(200);
    expect((mocks.rpc.mock.calls[1]![1] as { p_events: object[] }).p_events[0]).not.toHaveProperty("today");
  });
  it("refuses more check-ins today than in the whole month, without touching the database", async () => {
    expect((await POST(signed(JSON.stringify({ events: [{ ...total, today: 813 }] })))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("stores tv.today through apply_tv_today with the suffix as its seq", async () => {
    const response = await POST(signed(JSON.stringify({ events: [{ ...tvDay, event_id: "tv.today:2026-12-10:2" }] })));
    expect([response.status, await response.json()]).toEqual([200, { accepted: 1, retry: [] }]);
    expect(mocks.rpc).toHaveBeenCalledWith("apply_tv_today", { p_events: [{
      event_id: "tv.today:2026-12-10:2", date: "2026-12-10", seq: 2, birthdays: tvDay.birthdays, all_time: tvDay.allTime,
    }] });
  });
  it("refuses a birthday carrying more than a first name and last initial, or an id for another day (400, no database)", async () => {
    for (const bad of [
      { ...tvDay, birthdays: [{ first: "Ruby", lastInitial: "S", year: 1990 }] },
      { ...tvDay, birthdays: [{ first: "Ruby", lastInitial: "Smith" }] },
      { ...tvDay, birthdays: [{ first: "Ruby", lastInitial: "S", memberNumber: "ANON1" }] },
      { ...tvDay, event_id: "tv.today:2026-12-11" },
      { ...tvDay, allTime: [{ memberNumber: "ANON1", visits: 0 }] },
    ]) expect((await POST(signed(JSON.stringify({ events: [bad] })))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("answers 400 when the database refuses a day as impossible", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 0, duplicate: 0, stale: 0, rejected: 1 }, error: null });
    expect((await POST(signed(JSON.stringify({ events: [tvDay] })))).status).toBe(400);
  });
});
