import { describe, expect, it } from "vitest";
import { entitlementsFrom, membershipChangedEventSchema } from "./membership";
import { ahpSyncWebhookSchema } from "./webhook";

// Synthetic member numbers and ids.
const change = {
  event_id: "mem:ASSE0001:0123456789ab", seq: 41, type: "membership.changed", member: "ASSE0001",
  status: "PaymentIssue", current: true, memberClass: "customer", planKind: "membership",
  recoveryAccess: true, classAccess: false, includedSessionsPerWeek: 1, asOf: "2026-12-04T02:00:00.000Z",
} as const;
const day = { event_id: "att:ASSE0001:2026-12-10:ab12", seq: 40, type: "attendance.day", member: "ASSE0001", date: "2026-12-10", kinds: ["gym"] };

describe("membership.changed events", () => {
  it("accepts the agreed shape, alone or mixed with attended days", () => {
    expect(membershipChangedEventSchema.safeParse(change).success).toBe(true);
    expect(ahpSyncWebhookSchema.safeParse({ events: [day, change] }).success).toBe(true);
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...change, recoveryAccess: null, classAccess: null, includedSessionsPerWeek: null }] }).success).toBe(true);
  });
  it.each([
    { plan: "Gold (Direct Debit)" }, { price: 60 }, { planKind: "vip" }, { memberClass: "test" },
    { includedSessionsPerWeek: 15 }, { includedSessionsPerWeek: -1 }, { seq: 0 }, { member: "ASSE 0001" },
    { event_id: "mem:ASSE0001:%" }, { status: "x".repeat(41) }, { current: "yes" },
  ])("refuses an event with %j", (bad) => {
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...change, ...bad }] }).success).toBe(false);
  });
  it("refuses a type nobody agreed", () => {
    expect(ahpSyncWebhookSchema.safeParse({ events: [{ ...change, type: "member.anniversary" }] }).success).toBe(false);
  });
  it("builds the same snapshot as linking, carrying whether the membership is current", () => {
    expect(entitlementsFrom({ ...change, recoveryAccess: null, current: false })).toEqual({
      current: false, recovery_access: false, class_access: false, included_coaching_per_week: 1,
      plan_kind: "membership", member_class: "customer", as_of: "2026-12-04T02:00:00.000Z",
    });
  });
});
