import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), single: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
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

describe("ahp-sync check-in webhook", () => {
  it("counts held events as accepted and hands back events for members it doesn't know", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { applied: 1, duplicate: 1, stale: 1, unknown: 1, unknown_ids: ["att:9999:2026-12-10:aa"] }, error: null });
    const response = await POST(signed(JSON.stringify({ events: [event] })));
    expect(await response.json()).toEqual({ accepted: 3, not_accepted: ["att:9999:2026-12-10:aa"], applied: 1, duplicate: 1, stale: 1 });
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
