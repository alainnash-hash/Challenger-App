import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { attendanceDaySchema, attendanceEventSchema } from "./attendance";
import { ahpSyncWebhookSchema } from "./webhook";
import { backfillEvents } from "@/lib/member/link";

// Synthetic. The Early bird flag (Jimmy, 8 Dec): an optional boolean on the day, never a time, so older senders stay valid.
const event = { event_id: "att:ASSE0001:2026-12-09:ab12", seq: 3, type: "attendance.day", member: "ASSE0001", date: "2026-12-09", kinds: ["gym"] };
const rules = { pointsStartDate: null, checkin: 10, recovery: 15 };

describe("earlyBird on an attendance event", () => {
  it("is optional: a sender that omits it stays valid, as before", () => {
    expect(attendanceEventSchema.safeParse(event).success).toBe(true);
    expect(ahpSyncWebhookSchema.safeParse({ events: [event] }).success).toBe(true);
  });
  it("accepts a JSON boolean, true or false", () => {
    expect(attendanceEventSchema.parse({ ...event, earlyBird: true }).earlyBird).toBe(true);
    expect(attendanceEventSchema.parse({ ...event, earlyBird: false }).earlyBird).toBe(false);
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...event, earlyBird: true }] }).success).toBe(true);
  });
  it("refuses anything else (a string, a number, null): a bad field is a 400 for the batch like any other", () => {
    for (const bad of ["true", "yes", 1, 0, null, {}, []]) expect(attendanceEventSchema.safeParse({ ...event, earlyBird: bad }).success).toBe(false);
  });
  it("never takes a time: a scan time field, in any spelling, is still an unknown field", () => {
    for (const field of ["firstScanAt", "first_scan_at", "scannedAt", "time"]) expect(attendanceEventSchema.safeParse({ ...event, [field]: "2026-12-09T19:42:11.000Z" }).success).toBe(false);
  });
});

describe("earlyBird on a backfilled day", () => {
  it("is optional and a boolean, like on the event", () => {
    expect(attendanceDaySchema.safeParse({ date: "2026-12-09", kinds: ["gym"] }).success).toBe(true);
    expect(attendanceDaySchema.safeParse({ date: "2026-12-09", kinds: ["gym"], earlyBird: true }).success).toBe(true);
    expect(attendanceDaySchema.safeParse({ date: "2026-12-09", kinds: ["gym"], earlyBird: "true" }).success).toBe(false);
    expect(attendanceDaySchema.safeParse({ date: "2026-12-09", kinds: ["gym"], firstScanAt: "2026-12-09T19:42:11.000Z" }).success).toBe(false);
  });
  it("is handed to the database only when the gym said so (the events keep their old shape otherwise)", () => {
    const events = backfillEvents("ASSE0001", [
      { date: "2026-12-08", kinds: ["gym"] }, { date: "2026-12-09", kinds: ["gym"], earlyBird: true }, { date: "2026-12-10", kinds: ["recovery"], earlyBird: false },
    ], rules);
    expect(events[0]).toEqual({ member: "ASSE0001", date: "2026-12-08", kinds: ["gym"], seq: 0, points: expect.any(Number) });
    expect(Object.keys(events[0]!)).not.toContain("early_bird");
    expect(events[1]).toMatchObject({ date: "2026-12-09", early_bird: true });
    expect(events[2]).toMatchObject({ date: "2026-12-10", early_bird: false });
  });
});
