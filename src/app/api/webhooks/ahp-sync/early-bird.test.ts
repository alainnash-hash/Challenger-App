import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), single: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/events", () => ({ recordSecurityEvent: () => undefined }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.9", takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ single: mocks.single }) }), rpc: mocks.rpc }),
}));
import { POST } from "./route";

// Synthetic secret and member numbers; Supabase is mocked. The Early bird flag on attendance.day (Jimmy, 8 Dec).
const secret = "fixture-webhook-secret-not-real-0123456789";
const day = { event_id: "att:ASSE0001:2026-12-09:ab12", seq: 3, type: "attendance.day", member: "ASSE0001", date: "2026-12-09", kinds: ["gym"] };
const signed = (body: string) => {
  const time = Math.floor(Date.now() / 1000);
  return new Request("https://rewards.example.test/api/webhooks/ahp-sync", {
    method: "POST", body, headers: { "content-type": "application/json", "x-ahp-time": String(time), "x-ahp-signature": createHmac("sha256", secret).update(`${time}.${body}`).digest("hex") },
  });
};
const sent = () => (mocks.rpc.mock.calls[0]![1] as { p_events: Record<string, unknown>[] }).p_events;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ AHP_SYNC_WEBHOOK_SECRET: secret });
  mocks.limit.mockResolvedValue("ok");
  mocks.single.mockResolvedValue({ data: { points_checkin: 10, points_recovery: 15, points_start_date: "2026-12-08" }, error: null });
  mocks.rpc.mockResolvedValue({ data: { applied: 1, duplicate: 0, stale: 0, unknown: 0, unknown_ids: [] }, error: null });
});

describe("the Early bird flag on the webhook", () => {
  it("is handed to the database as early_bird when the gym sent it (true or false)", async () => {
    expect((await POST(signed(JSON.stringify({ events: [{ ...day, earlyBird: true }] })))).status).toBe(200);
    expect(sent()[0]).toMatchObject({ event_id: day.event_id, early_bird: true });
    mocks.rpc.mockClear();
    await POST(signed(JSON.stringify({ events: [{ ...day, earlyBird: false }] })));
    expect(sent()[0]).toMatchObject({ early_bird: false });
  });
  it("is left out of what the database receives when the sender omitted it (older senders are unchanged)", async () => {
    await POST(signed(JSON.stringify({ events: [day] })));
    expect(Object.keys(sent()[0]!)).not.toContain("early_bird");
    expect(sent()[0]).toEqual({ event_id: day.event_id, member: "ASSE0001", date: "2026-12-09", kinds: ["gym"], seq: 3, points: expect.any(Number) });
  });
  it("refuses a flag that isn't a boolean (400, nothing stored) and any scan time (400, nothing stored)", async () => {
    for (const bad of [{ earlyBird: "true" }, { earlyBird: 1 }, { earlyBird: null }, { firstScanAt: "2026-12-09T19:42:11.000Z" }]) {
      expect((await POST(signed(JSON.stringify({ events: [{ ...day, ...bad }] })))).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
