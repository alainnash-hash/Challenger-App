import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { AhpSyncUnavailable, type AhpSyncClient, type Membership } from "@/lib/ahp-sync/client";
import { ClaimLost, linkMembership, staffLinkMembership, staffUnlinkMembership, type LinkStore } from "./link";

// Fakes only: synthetic member numbers and emails, no network or database.
const membership: Membership = { memberNumber: "ASSE0001", status: "Active", current: true, memberClass: "customer", planKind: "membership",
  plan: "Gold (Direct Debit)", recoveryAccess: true, classAccess: false, includedSessionsPerWeek: 1, asOf: "2026-12-03T08:00:00Z" };

let store: { [K in keyof LinkStore]: ReturnType<typeof vi.fn> };
let sync: { [K in keyof AhpSyncClient]: ReturnType<typeof vi.fn> };
const run = () => linkMembership({ userId: "user-1", email: "sam@example.test", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });

beforeEach(() => {
  store = {
    memberFor: vi.fn().mockResolvedValue({ id: "m-1", status: "pending_link", clubfitMemberId: null }),
    memberById: vi.fn().mockResolvedValue({ id: "m-1", status: "pending_link", clubfitMemberId: null, email: "sam@example.test" }),
    unlink: vi.fn().mockResolvedValue(undefined),
    recordIssue: vi.fn().mockResolvedValue(undefined),
    completeLink: vi.fn().mockResolvedValue(undefined),
    pointRules: vi.fn().mockResolvedValue({ pointsStartDate: "2026-12-10", checkin: 10, recovery: 15 }),
    applyDays: vi.fn().mockResolvedValue(undefined),
    markBackfilled: vi.fn().mockResolvedValue(undefined),
    claimNumber: vi.fn().mockResolvedValue({ result: "claimed" }),
    releaseNumber: vi.fn().mockResolvedValue(true),
    holdsClaim: vi.fn().mockResolvedValue(true),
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
    // ahp-sync re-checks the sign-in email for a self-link.
    expect(sync.link).toHaveBeenCalledWith("ASSE0001", true, { kind: "self", email: "sam@example.test", rewardsAccountId: "m-1" });
    expect(store.completeLink).toHaveBeenCalledWith("m-1", expect.any(String), { memberNumber: "ASSE0001", firstName: "Sam", membership });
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
    store.claimNumber.mockResolvedValue({ result: "taken", holder: "m-2" });
    expect(await run()).toBe("several");
    expect(sync.link).not.toHaveBeenCalled();
  });
  it("follows ahp-sync when it refuses the link (404 and 409)", async () => {
    sync.link.mockResolvedValue("not_found");
    expect(await run()).toBe("none");
    sync.link.mockResolvedValue("not_current");
    expect(await run()).toBe("inactive");
    sync.link.mockResolvedValue("email_mismatch");
    expect(await run()).toBe("none");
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
  it("tells the member honestly when their email is on another sign-in", async () => {
    store.memberFor.mockResolvedValue(null);
    expect(await run()).toBe("email_taken");
    expect(sync.lookup).not.toHaveBeenCalled();
  });
  it("still links when loading past visits fails, and leaves it marked for a retry", async () => {
    sync.attendance.mockRejectedValue(new AhpSyncUnavailable("down"));
    expect(await run()).toBe("linked");
    expect(store.markBackfilled).not.toHaveBeenCalled();
  });
  it("marks past visits as loaded once they are in", async () => {
    await run();
    expect(store.markBackfilled).toHaveBeenCalledWith("m-1");
  });
  it("undoes the ahp-sync link and gives the claim back if saving the link fails", async () => {
    store.completeLink.mockRejectedValue(new Error("database down"));
    await expect(run()).rejects.toThrow("database down");
    expect(sync.link).toHaveBeenLastCalledWith("ASSE0001", false);
    expect(store.releaseNumber).toHaveBeenCalledWith("m-1", expect.any(String));
  });
  it("claims the number before telling the gym, and never undoes a link another account won (H2)", async () => {
    store.claimNumber.mockResolvedValue({ result: "taken" });
    expect(await run()).toBe("several");
    expect(sync.link).not.toHaveBeenCalled();
    expect(store.releaseNumber).not.toHaveBeenCalled();
  });
  it("gives the claim back when the gym refuses", async () => {
    sync.link.mockResolvedValue("not_current");
    expect(await run()).toBe("inactive");
    expect(store.releaseNumber).toHaveBeenCalledWith("m-1", expect.any(String));
    expect(sync.link).toHaveBeenCalledTimes(1);
  });
  it("does nothing twice for a member already linked, and nothing at all before ahp-sync is set up", async () => {
    store.memberFor.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "ASSE0001" });
    expect(await run()).toBe("linked");
    expect(sync.lookup).not.toHaveBeenCalled();
    expect(await linkMembership({ userId: "user-1", email: "sam@example.test", store: store as unknown as LinkStore, sync: null })).toBe("not_configured");
  });
});

describe("reception linking", () => {
  const staffLink = (memberNumber = "1126") =>
    staffLinkMembership({ memberId: "m-1", memberNumber, staffName: "Reception One", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });

  it("links by the checked member number and says whether the sign-in email matches it", async () => {
    sync.lookup.mockResolvedValue({ state: "one", member: { memberNumber: "1126", firstName: null, status: "Active", memberClass: "staff" } });
    expect(await staffLink("1126")).toEqual({ outcome: "linked", emailMatches: true });
    expect(sync.link).toHaveBeenCalledWith("1126", true, { kind: "staff", staffName: "Reception One", rewardsAccountId: "m-1" });
    expect(store.completeLink).toHaveBeenCalledWith("m-1", expect.any(String), expect.objectContaining({ memberNumber: "1126" }));
  });
  it("still links when the email points elsewhere, but flags it", async () => {
    sync.lookup.mockResolvedValue({ state: "none" });
    expect(await staffLink("1126")).toEqual({ outcome: "linked", emailMatches: false });
  });
  it("refuses unknown members, a different existing link and a number someone else holds", async () => {
    store.memberById.mockResolvedValueOnce(null);
    expect(await staffLink()).toEqual({ outcome: "member_not_found" });
    store.memberById.mockResolvedValueOnce({ id: "m-1", status: "active", clubfitMemberId: "ASSE0009", email: "sam@example.test" });
    expect(await staffLink("1126")).toEqual({ outcome: "already_linked" });
    store.claimNumber.mockResolvedValueOnce({ result: "taken", holder: "m-2" });
    expect(await staffLink("1126")).toMatchObject({ outcome: "number_taken", holderMemberId: "m-2" });
    expect(sync.link).not.toHaveBeenCalled();
  });
  it("answers linked again without a second link for the same number", async () => {
    store.memberById.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "1126", email: "sam@example.test" });
    expect((await staffLink("1126")).outcome).toBe("linked");
    expect(sync.link).not.toHaveBeenCalled();
    expect(store.completeLink).not.toHaveBeenCalled();
  });
  it("passes on ahp-sync's refusals and outages", async () => {
    sync.link.mockResolvedValueOnce("not_current");
    expect((await staffLink()).outcome).toBe("not_current");
    sync.link.mockResolvedValueOnce("not_found");
    expect((await staffLink()).outcome).toBe("not_found");
    sync.link.mockRejectedValueOnce(new AhpSyncUnavailable("down"));
    expect((await staffLink()).outcome).toBe("unavailable");
    expect(store.releaseNumber).toHaveBeenCalled();
  });
});

describe("reception linking edge cases", () => {
  const staffLink = (memberNumber = "1126") =>
    staffLinkMembership({ memberId: "m-1", memberNumber, staffName: "Reception One", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });
  it("still links when the email check fails, without claiming a match (L4)", async () => {
    sync.lookup.mockRejectedValue(new AhpSyncUnavailable("down"));
    expect(await staffLink()).toEqual({ outcome: "linked", emailMatches: false });
  });
  it("compares member numbers trimmed and case-insensitively (L5)", async () => {
    sync.lookup.mockResolvedValue({ state: "one", member: { memberNumber: "asse0001", firstName: null, status: "Active", memberClass: "customer" } });
    expect((await staffLink("ASSE0001")).emailMatches).toBe(true);
  });
  it("reports a number another account claimed first", async () => {
    store.claimNumber.mockResolvedValue({ result: "taken" });
    expect((await staffLink()).outcome).toBe("number_taken");
    expect(sync.link).not.toHaveBeenCalled();
  });
  it("keeps the name from ahp-sync's membership answer when reception links (L3)", async () => {
    sync.membership.mockResolvedValue({ ...membership, firstName: "Sam" });
    await staffLink();
    expect(store.completeLink).toHaveBeenCalledWith("m-1", expect.any(String), expect.objectContaining({ firstName: "Sam" }));
  });
});

describe("one claim per attempt (review N1-N3)", () => {
  const staffLink = () =>
    staffLinkMembership({ memberId: "m-1", memberNumber: "1126", staffName: "Reception One", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });
  it("uses a fresh token for each attempt, and completes with the same one", async () => {
    await run();
    const token = store.claimNumber.mock.calls[0]![2];
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    expect(store.completeLink.mock.calls[0]![1]).toBe(token);
  });
  it("tells a member to try again while another attempt on them is running", async () => {
    store.claimNumber.mockResolvedValue({ result: "in_progress" });
    expect(await run()).toBe("unavailable");
    expect(sync.link).not.toHaveBeenCalled();
    expect(store.recordIssue).not.toHaveBeenCalled();
    expect((await staffLink()).outcome).toBe("in_progress");
  });
  it("reports a member who became linked meanwhile as changed, not as a taken number", async () => {
    store.claimNumber.mockResolvedValue({ result: "not_claimable" });
    expect((await staffLink()).outcome).toBe("member_changed");
  });
  it("tells reception which account holds the number", async () => {
    store.claimNumber.mockResolvedValue({ result: "taken", holder: "m-2" });
    expect(await staffLink()).toMatchObject({ outcome: "number_taken", holderMemberId: "m-2" });
  });
  it("never undoes the gym link once the claim was taken over", async () => {
    store.completeLink.mockRejectedValue(new ClaimLost("lost"));
    await expect(run()).rejects.toBeInstanceOf(ClaimLost);
    expect(sync.link).toHaveBeenCalledTimes(1);
    expect(sync.link).toHaveBeenCalledWith("ASSE0001", true, expect.anything());
  });
  it("undoes the gym link only while this attempt still holds the claim", async () => {
    sync.membership.mockResolvedValue({ ...membership, current: false });
    store.holdsClaim.mockResolvedValue(false);
    expect(await run()).toBe("inactive");
    expect(sync.link).toHaveBeenCalledTimes(1);
  });
});

describe("undoing a link", () => {
  const unlink = () => staffUnlinkMembership({ memberId: "m-1", requestId: "r-1", store: store as unknown as LinkStore, sync: sync as unknown as AhpSyncClient });
  it("stops ahp-sync first, then clears the member's days and points", async () => {
    store.memberById.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "1126", email: "sam@example.test" });
    expect(await unlink()).toEqual({ outcome: "unlinked", previousMemberNumber: "1126" });
    expect(sync.link).toHaveBeenCalledWith("1126", false);
    expect(store.unlink).toHaveBeenCalledWith("m-1", "r-1");
    expect(sync.link.mock.invocationCallOrder[0]).toBeLessThan(store.unlink.mock.invocationCallOrder[0]!);
  });
  it("changes nothing locally when the gym side refuses the unlink (M3)", async () => {
    store.memberById.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "1126", email: "sam@example.test" });
    sync.link.mockResolvedValue("not_current");
    expect(await unlink()).toEqual({ outcome: "unavailable" });
    expect(store.unlink).not.toHaveBeenCalled();
  });
  it("carries on when the gym side never had the link", async () => {
    store.memberById.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "1126", email: "sam@example.test" });
    sync.link.mockResolvedValue("not_found");
    expect((await unlink()).outcome).toBe("unlinked");
  });
  it("changes nothing locally when ahp-sync can't be told", async () => {
    store.memberById.mockResolvedValue({ id: "m-1", status: "active", clubfitMemberId: "1126", email: "sam@example.test" });
    sync.link.mockRejectedValue(new AhpSyncUnavailable("down"));
    expect(await unlink()).toEqual({ outcome: "unavailable" });
    expect(store.unlink).not.toHaveBeenCalled();
  });
  it("is a no-op for a member who isn't linked, and reports unknown members", async () => {
    expect(await unlink()).toEqual({ outcome: "unlinked" });
    expect(sync.link).not.toHaveBeenCalled();
    store.memberById.mockResolvedValue(null);
    expect(await unlink()).toEqual({ outcome: "member_not_found" });
  });
});
