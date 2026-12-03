import type { AhpSyncClient, Membership } from "@/lib/ahp-sync/client";
import { AhpSyncUnavailable, type LinkContext } from "@/lib/ahp-sync/client";
import { randomUUID } from "node:crypto";
import { pointsForDay, type AttendanceDay, type PointRules } from "@/lib/domain/attendance";

// Linking a signed-in member to their ClubFit membership through ahp-sync.
// Nash's rule (2026-12-03): an email that matches exactly one current member
// links automatically; no match, a shared email or a membership that isn't
// current goes to reception. Steps are kept here, free of database code, so
// they can be tested; the database side is in ./store.ts.

export type LinkIssue = "several" | "none" | "inactive" | "unavailable";
// email_taken can't be stored on a member row (the clash is the reason there is
// no row for this sign-in), so it is only ever an outcome shown to the member.
export type LinkOutcome = "linked" | LinkIssue | "email_taken" | "not_configured";

export type ClaimResult =
  | { result: "claimed" }
  | { result: "taken"; holder?: string }
  | { result: "in_progress" }
  | { result: "not_claimable" }
  | { result: "member_not_found" };

// This attempt's claim was taken over (it ran past five minutes): its gym link
// may now belong to another attempt, so it must not be undone.
export class ClaimLost extends Error {}

export type MemberRow = { id: string; status: "pending_link" | "active" | "inactive"; clubfitMemberId: string | null; email?: string };

export type LinkStore = {
  // The member row for this sign-in, created on first use. Null if the email
  // already belongs to another sign-in (staff sort that out).
  memberFor(userId: string, email: string): Promise<MemberRow | null>;
  memberById(memberId: string): Promise<MemberRow | null>;
  // Removes the member's days, zeroes each day's points and clears the link.
  unlink(memberId: string, requestId: string): Promise<void>;
  memberNumberTaken(memberNumber: string, exceptId: string): Promise<boolean>;
  recordIssue(memberId: string, issue: LinkIssue): Promise<void>;
  // Throws ClaimLost if this attempt no longer holds the claim.
  completeLink(memberId: string, token: string, link: { memberNumber: string; firstName: string | null; membership: Membership }): Promise<void>;
  pointRules(): Promise<PointRules>;
  applyDays(events: { member: string; date: string; kinds: string[]; seq: 0; points: number }[]): Promise<void>;
  markBackfilled(memberId: string): Promise<void>;
  // Claims the number for one attempt (token) before the gym is told.
  claimNumber(memberId: string, memberNumber: string, token: string): Promise<ClaimResult>;
  // Gives the claim back; true only if this attempt still held it.
  releaseNumber(memberId: string, token: string): Promise<boolean>;
  // Whether this attempt still holds the claim (checked before any undo at the gym).
  holdsClaim(memberId: string, token: string): Promise<boolean>;
};

// Visits before this are not in ahp-sync (its scans start 27 May 2024).
export const BACKFILL_FROM = "2024-05-01";

export function entitlementsFrom(membership: Membership) {
  // Unknown access (a plan not yet in ahp-sync's plan list) counts as not
  // included, so a member is never asked to use something they may not have.
  return {
    recovery_access: membership.recoveryAccess === true,
    class_access: membership.classAccess === true,
    included_coaching_per_week: membership.includedSessionsPerWeek ?? 0,
    plan_kind: membership.planKind,
    member_class: membership.memberClass,
    as_of: membership.asOf,
  };
}

export function backfillEvents(memberNumber: string, days: AttendanceDay[], rules: PointRules) {
  return days.map((day) => ({ member: memberNumber, date: day.date, kinds: [...day.kinds], seq: 0 as const, points: pointsForDay(day.date, day.kinds, rules) }));
}

// Member numbers compare trimmed and case-insensitively (L5).
const sameNumber = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

export async function linkMembership({ userId, email, store, sync }: {
  userId: string;
  email: string;
  store: LinkStore;
  sync: AhpSyncClient | null;
}): Promise<LinkOutcome> {
  if (!sync) return "not_configured";
  const member = await store.memberFor(userId, email);
  if (!member) return "email_taken";
  if (member.status === "active" && member.clubfitMemberId) return "linked";

  const fail = async (issue: LinkIssue) => { await store.recordIssue(member.id, issue); return issue; };
  try {
    const found = await sync.lookup(email);
    if (found.state !== "one") return await fail(found.state);
    const { memberNumber } = found.member;
    // Someone else in Rewards already holds this membership: reception decides.
    if (await store.memberNumberTaken(memberNumber, member.id)) return await fail("several");

    const { outcome } = await finishLink({ memberId: member.id, memberNumber, firstName: found.member.firstName ?? null,
      who: { kind: "self", email, rewardsAccountId: member.id }, store, sync });
    if (outcome === "linked") return "linked";
    // Another attempt is running, or the member became linked meanwhile: not a
    // reception case, just try again shortly.
    if (outcome === "in_progress" || outcome === "not_claimable") return "unavailable";
    return await fail(outcome === "taken" ? "several" : outcome === "not_found" ? "none" : "inactive");
  } catch (error) {
    if (error instanceof AhpSyncUnavailable) return await fail("unavailable");
    throw error;
  }
}

// The steps shared by self-linking and reception linking. Each attempt claims
// the number with its own token in one database call before the gym is told
// (review H2, N1). Release, completion and any undo at the gym only act while
// that token still holds the claim, so two attempts can't undo each other.
type FinishOutcome = "linked" | "not_found" | "not_current" | "taken" | "in_progress" | "not_claimable";
async function finishLink({ memberId, memberNumber, firstName, who, store, sync }: {
  memberId: string;
  memberNumber: string;
  firstName: string | null;
  who: LinkContext;
  store: LinkStore;
  sync: AhpSyncClient;
}): Promise<{ outcome: FinishOutcome; holder?: string }> {
  const token = randomUUID();
  const claim = await store.claimNumber(memberId, memberNumber, token);
  if (claim.result === "taken") return { outcome: "taken", holder: claim.holder };
  if (claim.result === "in_progress") return { outcome: "in_progress" };
  if (claim.result !== "claimed") return { outcome: "not_claimable" };

  // Undo only a gym link this attempt made, and only while it still holds the claim.
  const giveBack = async (undoGym: boolean) => {
    try {
      if (undoGym && await store.holdsClaim(memberId, token)) await sync.link(memberNumber, false);
    } catch { /* the gym link is reported, and the claim still expires */ }
    await store.releaseNumber(memberId, token).catch(() => false);
  };

  let linked: Awaited<ReturnType<AhpSyncClient["link"]>>;
  try {
    linked = await sync.link(memberNumber, true, who);
  } catch (error) {
    await giveBack(false);
    throw error;
  }
  if (linked !== "ok") {
    await giveBack(false);
    // ahp-sync re-checks a self-link's email; a mismatch is a reception case.
    return { outcome: linked === "email_mismatch" ? "not_found" : linked };
  }
  try {
    const membership = await sync.membership(memberNumber);
    if (!membership || !membership.current) {
      await giveBack(true);
      return { outcome: "not_current" };
    }
    await store.completeLink(memberId, token, { memberNumber, firstName: firstName ?? membership.firstName ?? null, membership });
  } catch (error) {
    // A lost claim means another attempt may own the gym link now: leave it.
    await giveBack(!(error instanceof ClaimLost));
    throw error;
  }

  // Past visits fill the streak (points only from launch). If this fails the
  // member is still linked, and backfilled_at stays empty so it's retried.
  await backfill({ memberId, memberNumber, store, sync }).catch(() => undefined);
  return { outcome: "linked" };
}

// Loads a linked member's past visits and marks when that succeeded.
export async function backfill({ memberId, memberNumber, store, sync }: {
  memberId: string;
  memberNumber: string;
  store: LinkStore;
  sync: AhpSyncClient;
}) {
  const days = await sync.attendance(memberNumber, BACKFILL_FROM);
  const rules = await store.pointRules();
  const events = backfillEvents(memberNumber, days, rules);
  for (let start = 0; start < events.length; start += 1000) await store.applyDays(events.slice(start, start + 1000));
  await store.markBackfilled(memberId);
}

export type StaffLinkOutcome = "linked" | "member_not_found" | "already_linked" | "number_taken" | "not_found" | "not_current" | "unavailable" | "in_progress" | "member_changed";

// Reception links a member who was sent to them, after checking who they are,
// by the member number on their card (the barcode is the member number). No
// email match is required, but emailMatches says whether ahp-sync's lookup of
// the member's sign-in email points at this same number, so the dashboard can
// warn reception when it doesn't (Jimmy's condition, approving for Nash).
export async function staffLinkMembership({ memberId, memberNumber, staffName, store, sync }: {
  memberId: string;
  memberNumber: string;
  staffName: string;
  store: LinkStore;
  sync: AhpSyncClient;
}): Promise<{ outcome: StaffLinkOutcome; emailMatches?: boolean; holderMemberId?: string }> {
  const member = await store.memberById(memberId);
  if (!member) return { outcome: "member_not_found" };
  if (member.clubfitMemberId && member.clubfitMemberId !== memberNumber) return { outcome: "already_linked" };
  if (!member.clubfitMemberId && await store.memberNumberTaken(memberNumber, member.id)) return { outcome: "number_taken" };
  // A failed email check never blocks reception: it just can't confirm a match (L4).
  let emailMatches = false;
  if (member.email) {
    try {
      const found = await sync.lookup(member.email);
      emailMatches = found.state === "one" && sameNumber(found.member.memberNumber, memberNumber);
    } catch { emailMatches = false; }
  }
  if (member.clubfitMemberId === memberNumber && member.status === "active") return { outcome: "linked", emailMatches };
  try {
    const done = await finishLink({ memberId: member.id, memberNumber, firstName: null,
      who: { kind: "staff", staffName, rewardsAccountId: member.id }, store, sync });
    if (done.outcome === "taken") return { outcome: "number_taken", emailMatches, ...(done.holder ? { holderMemberId: done.holder } : {}) };
    // N3: the member's state changed under us (linked meanwhile), distinct from a taken number.
    if (done.outcome === "not_claimable") return { outcome: "member_changed", emailMatches };
    return { outcome: done.outcome, emailMatches };
  } catch (error) {
    if (error instanceof AhpSyncUnavailable) return { outcome: "unavailable" };
    throw error;
  }
}

export type StaffUnlinkOutcome = { outcome: "unlinked" | "member_not_found" | "unavailable"; previousMemberNumber?: string };

// Undoes a link (a wrong one by reception, say): ahp-sync stops sending first,
// then Rewards removes the days, takes the points back and clears the
// membership details. Already unlinked: nothing to do.
export async function staffUnlinkMembership({ memberId, requestId, store, sync }: {
  memberId: string;
  requestId: string;
  store: LinkStore;
  sync: AhpSyncClient;
}): Promise<StaffUnlinkOutcome> {
  const member = await store.memberById(memberId);
  if (!member) return { outcome: "member_not_found" };
  if (!member.clubfitMemberId) return { outcome: "unlinked" };
  // Carry on only if the gym side agreed (or never had the link): review M3.
  try {
    const result = await sync.link(member.clubfitMemberId, false);
    if (result !== "ok" && result !== "not_found") return { outcome: "unavailable" };
  } catch (error) {
    if (error instanceof AhpSyncUnavailable) return { outcome: "unavailable" };
    throw error;
  }
  await store.unlink(member.id, requestId);
  return { outcome: "unlinked", previousMemberNumber: member.clubfitMemberId };
}
