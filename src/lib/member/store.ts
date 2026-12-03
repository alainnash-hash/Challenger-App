import "server-only";

import type { PointRules } from "@/lib/domain/attendance";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { entitlementsFrom, type LinkStore, type MemberRow } from "./link";

// The database side of linking, with the server key. Every query is scoped to
// one member row; the member never chooses which row is written.
export function supabaseLinkStore(admin = createAdminClient()): LinkStore {
  const columns = "id, status, clubfit_member_id";
  const toRow = (row: { id: string; status: MemberRow["status"]; clubfit_member_id: string | null }): MemberRow =>
    ({ id: row.id, status: row.status, clubfitMemberId: row.clubfit_member_id });
  const check = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

  return {
    async memberFor(userId, email) {
      const existing = check(await admin.from("members").select(columns).eq("auth_user_id", userId).maybeSingle());
      if (existing) return toRow(existing);
      const address = email.trim().toLowerCase();
      const created = await admin.from("members").insert({ auth_user_id: userId, email: address }).select(columns).single();
      if (!created.error) return toRow(created.data);
      // The email is already on a row: claim it only if no sign-in owns it yet.
      if ((created.error as { code?: string }).code !== "23505") throw created.error;
      const claimed = check(await admin.from("members").update({ auth_user_id: userId })
        .eq("email", address).is("auth_user_id", null).select(columns).maybeSingle());
      return claimed ? toRow(claimed) : null;
    },
    async memberById(memberId) {
      const row = check(await admin.from("members").select("id, status, clubfit_member_id, email").eq("id", memberId).maybeSingle());
      return row ? { ...toRow(row), email: row.email } : null;
    },
    async unlink(memberId, requestId) {
      const result = check(await admin.rpc("unlink_member", { p_member_id: memberId, p_request_id: requestId }));
      if ((result as { state?: string } | null)?.state !== "unlinked") throw new Error("Unlink did not complete");
    },
    async memberNumberTaken(memberNumber, exceptId) {
      const rows = check(await admin.from("members").select("id").eq("clubfit_member_id", memberNumber).neq("id", exceptId).limit(1));
      return (rows ?? []).length > 0;
    },
    async recordIssue(memberId, issue) {
      check(await admin.from("members").update({ link_issue: issue, link_checked_at: new Date().toISOString() })
        .eq("id", memberId).neq("status", "active"));
    },
    async completeLink(memberId, { memberNumber, firstName, membership }) {
      const now = new Date().toISOString();
      check(await admin.from("members").update({
        clubfit_member_id: memberNumber,
        // Reception linking has no name from ahp-sync: keep the one we have.
        ...(firstName ? { first_name: firstName } : {}),
        status: "active",
        membership_type: membership.planKind,
        entitlements: entitlementsFrom(membership) as NonNullable<Json>,
        entitlements_updated_at: now,
        link_issue: null,
        link_checked_at: now,
      }).eq("id", memberId));
    },
    async pointRules(): Promise<PointRules> {
      const settings = check(await admin.from("settings").select("points_checkin, points_recovery, points_start_date").single());
      if (!settings) throw new Error("Settings row missing");
      return { pointsStartDate: settings.points_start_date, checkin: settings.points_checkin, recovery: settings.points_recovery };
    },
    async claimNumber(memberId, memberNumber) {
      // One conditional update: the unique index on clubfit_member_id decides a race.
      const claimed = await admin.from("members").update({ clubfit_member_id: memberNumber })
        .eq("id", memberId).neq("status", "active").select("id");
      if (claimed.error) {
        if ((claimed.error as { code?: string }).code === "23505") return "taken";
        throw claimed.error;
      }
      return (claimed.data ?? []).length > 0 ? "claimed" : "taken";
    },
    async releaseNumber(memberId, memberNumber) {
      check(await admin.from("members").update({ clubfit_member_id: null })
        .eq("id", memberId).eq("clubfit_member_id", memberNumber).neq("status", "active"));
    },
    async markBackfilled(memberId) {
      check(await admin.from("members").update({ backfilled_at: new Date().toISOString() }).eq("id", memberId));
    },
    async applyDays(events) {
      check(await admin.rpc("apply_attendance_days", { p_events: events as unknown as Json }));
    },
  };
}
