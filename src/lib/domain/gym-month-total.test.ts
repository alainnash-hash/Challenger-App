import { describe, expect, it } from "vitest";
import { gymMonthTotalEventSchema, gymMonthTotalSeq } from "./gym-month-total";
import { ahpSyncWebhookSchema } from "./webhook";

// Synthetic: aggregate numbers only, no member anywhere.
const event = { event_id: "gym.month_total:2026-12-01:2026-12-08", type: "gym.month_total", month: "2026-12-01", memberDays: 812, asOf: "2026-12-08" };
const valid = (value: unknown) => gymMonthTotalEventSchema.safeParse(value).success;

describe("gym.month_total event", () => {
  it("accepts the agreed shape, a re-send suffix, a zero count, and the previous month's final", () => {
    expect(valid(event)).toBe(true);
    expect(valid({ ...event, event_id: `${event.event_id}:2` })).toBe(true);
    expect(valid({ ...event, event_id: `${event.event_id}:17`, memberDays: 0 })).toBe(true);
    expect(valid({ event_id: "gym.month_total:2026-11-01:2026-11-30", type: "gym.month_total", month: "2026-11-01", memberDays: 1900, asOf: "2026-11-30" })).toBe(true);
    expect(valid({ ...event, memberDays: 1_000_000 })).toBe(true);
  });
  it("is aggregate only: a member, a member number or any other field is refused", () => {
    expect(valid({ ...event, member: "ASSE0001" })).toBe(false);
    expect(valid({ ...event, seq: 1 })).toBe(false);
    expect(valid({ ...event, members: [] })).toBe(false);
  });
  it("needs a real first-of-month, a real day inside that month, and a whole non-negative count", () => {
    expect(valid({ ...event, month: "2026-12-02", event_id: "gym.month_total:2026-12-02:2026-12-08" })).toBe(false);
    expect(valid({ ...event, month: "2026-13-01", event_id: "gym.month_total:2026-13-01:2026-12-08" })).toBe(false);
    expect(valid({ ...event, asOf: "2026-12-32", event_id: "gym.month_total:2026-12-01:2026-12-32" })).toBe(false);
    expect(valid({ ...event, asOf: "2026-11-30", event_id: "gym.month_total:2026-12-01:2026-11-30" })).toBe(false);
    expect(valid({ ...event, asOf: "2027-01-01", event_id: "gym.month_total:2026-12-01:2027-01-01" })).toBe(false);
    expect(valid({ ...event, month: "2026-02-01", asOf: "2026-02-29", event_id: "gym.month_total:2026-02-01:2026-02-29" })).toBe(false);
    expect(valid({ ...event, memberDays: -1 })).toBe(false);
    expect(valid({ ...event, memberDays: 12.5 })).toBe(false);
    expect(valid({ ...event, memberDays: "812" })).toBe(false);
    expect(valid({ ...event, memberDays: 1_000_001 })).toBe(false);
    expect(valid({ ...event, memberDays: Number.NaN })).toBe(false);
  });
  it("the event_id must be the agreed form and say the same month and day as the fields", () => {
    expect(valid({ ...event, event_id: "gym.month_total:2026-12-01:2026-12-09" })).toBe(false);
    expect(valid({ ...event, event_id: "gym.month_total:2026-11-01:2026-12-08" })).toBe(false);
    expect(valid({ ...event, event_id: "gym.month_total:2026-12-01" })).toBe(false);
    expect(valid({ ...event, event_id: "att:ASSE0001:2026-12-08:ab12" })).toBe(false);
    expect(valid({ ...event, event_id: `${event.event_id}:0` })).toBe(false);
    expect(valid({ ...event, event_id: `${event.event_id}:x` })).toBe(false);
    expect(valid({ ...event, event_id: `${event.event_id}:2:3` })).toBe(false);
    expect(valid({ ...event, event_id: `${event.event_id}:1000` })).toBe(false);
  });
  it("is a type of its own: a wrong type name is refused", () => {
    expect(valid({ ...event, type: "gym.month_totals" })).toBe(false);
    expect(valid({ ...event, type: "attendance.day" })).toBe(false);
  });
});

describe("the suffix of a re-send", () => {
  it("is 1 when there is none, else the number", () => {
    expect(gymMonthTotalSeq("gym.month_total:2026-12-01:2026-12-08")).toBe(1);
    expect(gymMonthTotalSeq("gym.month_total:2026-12-01:2026-12-08:2")).toBe(2);
    expect(gymMonthTotalSeq("gym.month_total:2026-12-01:2026-12-08:15")).toBe(15);
    expect(gymMonthTotalSeq("att:ASSE0001:2026-12-08:ab12")).toBeNull();
    expect(gymMonthTotalSeq("gym.month_total:2026-12-01:2026-12-08:0")).toBeNull();
  });
});

describe("on the webhook", () => {
  it("is one of the types a signed batch may carry, and an unknown type still makes the batch invalid", () => {
    expect(ahpSyncWebhookSchema.safeParse({ events: [event] }).success).toBe(true);
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...event, type: "gym.something_else" }] }).success).toBe(false);
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...event, member: "ASSE0001" }] }).success).toBe(false);
  });
});
