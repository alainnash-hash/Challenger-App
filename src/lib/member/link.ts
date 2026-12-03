import type { AhpSyncClient, Membership } from "@/lib/ahp-sync/client";
import { AhpSyncUnavailable } from "@/lib/ahp-sync/client";
import { pointsForDay, type AttendanceDay, type PointRules } from "@/lib/domain/attendance";

// Linking a signed-in member to their ClubFit membership through ahp-sync.
// Nash's rule (2026-12-03): an email that matches exactly one current member
// links automatically; no match, a shared email or a membership that isn't
// current goes to reception. Steps are kept here, free of database code, so
// they can be tested; the database side is in ./store.ts.

export type LinkIssue = "several" | "none" | "inactive" | "unavailable";
export type LinkOutcome = "linked" | LinkIssue | "not_configured";

export type MemberRow = { id: string; status: "pending_link" | "active" | "inactive"; clubfitMemberId: string | null };

export type LinkStore = {
  // The member row for this sign-in, created on first use. Null if the email
  // already belongs to another sign-in (staff sort that out).
  memberFor(userId: string, email: string): Promise<MemberRow | null>;
  memberNumberTaken(memberNumber: string, exceptId: string): Promise<boolean>;
  recordIssue(memberId: string, issue: LinkIssue): Promise<void>;
  completeLink(memberId: string, link: { memberNumber: string; firstName: string | null; membership: Membership }): Promise<void>;
  pointRules(): Promise<PointRules>;
  applyDays(events: { member: string; date: string; kinds: string[]; seq: 0; points: number }[]): Promise<void>;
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

export async function linkMembership({ userId, email, store, sync }: {
  userId: string;
  email: string;
  store: LinkStore;
  sync: AhpSyncClient | null;
}): Promise<LinkOutcome> {
  if (!sync) return "not_configured";
  const member = await store.memberFor(userId, email);
  if (!member) return "unavailable";
  if (member.status === "active" && member.clubfitMemberId) return "linked";

  const fail = async (issue: LinkIssue) => { await store.recordIssue(member.id, issue); return issue; };
  try {
    const found = await sync.lookup(email);
    if (found.state !== "one") return await fail(found.state);
    const { memberNumber } = found.member;
    // Someone else in Rewards already holds this membership: reception decides.
    if (await store.memberNumberTaken(memberNumber, member.id)) return await fail("several");

    const linked = await sync.link(memberNumber, true);
    if (linked !== "ok") return await fail(linked === "not_found" ? "none" : "inactive");
    const membership = await sync.membership(memberNumber);
    if (!membership || !membership.current) {
      await sync.link(memberNumber, false);
      return await fail("inactive");
    }
    await store.completeLink(member.id, { memberNumber, firstName: found.member.firstName ?? null, membership });

    // Past visits fill the streak (points only from launch). If this fails the
    // member is still linked; new days keep arriving from ahp-sync.
    try {
      const days = await sync.attendance(memberNumber, BACKFILL_FROM);
      const rules = await store.pointRules();
      const events = backfillEvents(memberNumber, days, rules);
      for (let start = 0; start < events.length; start += 1000) await store.applyDays(events.slice(start, start + 1000));
    } catch {
      // Logged by the caller's platform; history can be loaded again later.
    }
    return "linked";
  } catch (error) {
    if (error instanceof AhpSyncUnavailable) return await fail("unavailable");
    throw error;
  }
}
