import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { AhpSyncUnavailable, type AhpSyncClient, type Membership } from "@/lib/ahp-sync/client";
import { linkMembership, type LinkStore } from "./link";

// Fakes only: synthetic member numbers and emails, no network or database.
const membership: Membership = { memberNumber: "ASSE0001", status: "Active", current: true, memberClass: "customer", planKind: "membership",
  plan: "Gold (Direct Debit)", recoveryAccess: true, classAccess: false, includedSessionsPerWeek: 1, asOf: "2026-12-03T08:00:00Z" };

let store: { [K in keyof LinkStore]: ReturnType<typeof vi.fn> };
let sync: { [K in keyof AhpSyncClient]: ReturnType<typeof vi.fn> };
const run = () => linkMembership({ userId: "user-1", email: "sam@example.test", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });

beforeEach(() => {
  store = {
    memberFor: vi.fn().mockResolvedValue({ id: "m-1", status: "pending_link", clubfitMemberId: null }),
    memberNumberTaken: vi.fn().mockResolvedValue(false),
    recordIssue: vi.fn().mockResolvedValue(undefined),
    completeLink: vi.fn().mockResolvedValue(undefined),
    pointRules: vi.fn().mockResolvedValue({ pointsStartDate: "2026-12-10", checkin: 10, recovery: 15 }),
    applyDays: vi.fn().mockResolvedValue(undefined),
  };
  sync = {
    lookup: vi.fn().mockResolvedValue({ state: "one", member: { memberNumber: "ASSE0001", firstName: "Sam", status: "Active", memberClass: "customer" } }),
    link: vi.fn().mockResolvedValue("ok"),
    membership: vi.fn().mockResolvedValue(membership),
    attendance: vi.fn().mockResolvedValue([{ date: "2026-12-01", kinds: ["gym"] }, { date: "2026-12-11", kinds: ["gym", "recovery"] }]),
  };
});

describe("linking a membership", () => {
  it("links an exact single match, saves the membership and loads past visits", async () => {
    expect(await run()).toBe("linked");
    expect(sync.link).toHaveBeenCalledWith("ASSE0001", true);
    expect(store.completeLink).toHaveBeenCalledWith("m-1", { memberNumber: "ASSE0001", firstName: "Sam", membership });
    // Past visits count for streaks; points only from the start date.
    expect(store.applyDays).toHaveBeenCalledWith([
      { member: "ASSE0001", date: "2026-12-01", kinds: ["gym"], seq: 0, points: 0 },
      { member: "ASSE0001", date: "2026-12-11", kinds: ["gym", "recovery"], seq: 0, points: 25 },
    ]);
  });
  it.each(["several", "none", "inactive"] as const)("sends a %s match to reception without linking", async (state) => {
    sync.lookup.mockResolvedValue({ state });
    expect(await run()).toBe(state);
    expect(store.recordIssue).toHaveBeenCalledWith("m-1", state);
    expect(sync.link).not.toHaveBeenCalled();
    expect(store.completeLink).not.toHaveBeenCalled();
  });
  it("refuses a membership another Rewards member already holds", async () => {
    store.memberNumberTaken.mockResolvedValue(true);
    expect(await run()).toBe("several");
    expect(sync.link).not.toHaveBeenCalled();
  });
  it("follows ahp-sync when it refuses the link (404 and 409)", async () => {
    sync.link.mockResolvedValue("not_found");
    expect(await run()).toBe("none");
    sync.link.mockResolvedValue("not_current");
    expect(await run()).toBe("inactive");
    expect(store.completeLink).not.toHaveBeenCalled();
  });
  it("undoes the link if the membership isn't current after all", async () => {
    sync.membership.mockResolvedValue({ ...membership, current: false });
    expect(await run()).toBe("inactive");
    expect(sync.link).toHaveBeenLastCalledWith("ASSE0001", false);
  });
  it("records an outage and does nothing else when ahp-sync is unreachable", async () => {
    sync.lookup.mockRejectedValue(new AhpSyncUnavailable("down"));
    expect(await run()).toBe("unavailable");
    expect(store.recordIssue).toHaveBeenCalledWith("m-1", "unavailable");
  });
  it("still links when loading past visits fails", async () => {
    sync.attendance.mockRejectedValue(new AhpSyncUnavailable("down"));
    expect(await run()).toBe("linked");
  });
  it("does nothing twice for a member already linked, and nothing at all before ahp-sync is set up", async () => {
    store.memberFor.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "ASSE0001" });
    expect(await run()).toBe("linked");
    expect(sync.lookup).not.toHaveBeenCalled();
    expect(await linkMembership({ userId: "user-1", email: "sam@example.test", store: store as unknown as LinkStore, sync: null })).toBe("not_configured");
  });
});
