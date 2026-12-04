import "server-only";

import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OverviewRows } from "./survivor-overview";

// Database side of the staff dashboard's admin API, with the server key.
export type QueueEntry = { id: string; email: string; firstName?: string; issue: string; checkedAt: string | null; createdAt: string };
export type Actor = { staffId: string; name: string };
export type LinkedMember = { id: string; emailMasked: string; linkedAt: string | null };

// "sam@example.test" → "s***@example.test": enough for reception to recognise
// the account, never the whole address.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

export function adminStore(admin = createAdminClient()) {
  const check = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };
  return {
    // Members sent to reception, newest first. Only the sign-in email and a
    // first name the member typed themselves (their nickname); nothing else.
    async linkQueue(): Promise<QueueEntry[]> {
      const rows = check(await admin.from("members").select("id, email, nickname, link_issue, link_checked_at, created_at")
        // Only cases reception can act on; a gym outage isn't one (L1).
        .neq("status", "active").in("link_issue", ["none", "several", "inactive"]).order("link_checked_at", { ascending: false }).limit(200)) ?? [];
      return rows.map((row) => ({
        id: row.id, email: row.email, issue: row.link_issue as string, checkedAt: row.link_checked_at, createdAt: row.created_at,
        ...(row.nickname ? { firstName: row.nickname } : {}),
      }));
    },
    // The active Rewards account linked to a gym member number, so reception
    // can undo a wrong link knowing only the number. The number is already
    // checked to be letters, digits and dashes, so ilike has no wildcards in
    // it: it is a case-insensitive exact match. "several" if more than one
    // account somehow holds it (claim_member_number should prevent that).
    async linkedMember(memberNumber: string): Promise<LinkedMember | "several" | null> {
      const rows = check(await admin.from("members").select("id, email, linked_at, entitlements_updated_at")
        .eq("status", "active").ilike("clubfit_member_id", memberNumber).limit(2)) ?? [];
      if (rows.length > 1) return "several";
      const row = rows[0];
      // linked_at is written once, when the link is saved (Jimmy, 4 Dec). Links
      // made after the migration but before this code shipped have none: their
      // snapshot time is the link time, since nothing else had moved it yet.
      return row ? { id: row.id, emailMasked: maskEmail(row.email), linkedAt: row.linked_at ?? row.entitlements_updated_at } : null;
    },
    // Everything the Survivor overview needs, for linked and joined members of
    // the running (or next) season. Reads only; the server key bypasses RLS.
    async survivorOverviewRows(today: string): Promise<OverviewRows> {
      const season = check(await admin.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions")
        .gte("ends_on", today).order("starts_on").limit(1).maybeSingle());
      const empty: OverviewRows = { season: null, members: [], days: [], away: [], completions: [], gymMissionIds: [], holidayWeeks: [] };
      if (!season) return empty;
      const joined = check(await admin.from("season_members").select("member_id, joined_at, members!inner(clubfit_member_id, status)")
        .eq("season_id", season.id).eq("members.status", "active").not("members.clubfit_member_id", "is", null).limit(5000)) ?? [];
      const members = joined.map((row) => ({ id: row.member_id, memberNumber: (row.members as { clubfit_member_id: string | null }).clubfit_member_id ?? "", joinedAt: new Date(row.joined_at).toISOString() }))
        .filter((member) => member.memberNumber !== "");
      if (members.length === 0) return { ...empty, season };
      const ids = members.map((member) => member.id);
      const opens = season.opens_on ?? season.starts_on;
      const [days, away, completions, missions, holiday] = await Promise.all([
        admin.from("attendance_days").select("member_id, local_date, kinds").in("member_id", ids).gte("local_date", opens).lte("local_date", season.ends_on).limit(50000),
        admin.from("away_workouts").select("member_id, local_date").in("member_id", ids).gte("local_date", opens).limit(50000),
        admin.from("mission_completions").select("member_id, mission_id, completed_on").in("member_id", ids).limit(50000),
        admin.from("season_missions").select("id, place").eq("season_id", season.id),
        admin.from("holiday_weeks").select("member_id, week_start").eq("season_id", season.id).in("member_id", ids),
      ]);
      return {
        season, members,
        days: check(days) ?? [], away: check(away) ?? [], completions: check(completions) ?? [],
        gymMissionIds: (check(missions) ?? []).filter((mission) => mission.place === "gym").map((mission) => mission.id),
        holidayWeeks: check(holiday) ?? [],
      };
    },
    // Recent Community posts for moderation, hidden ones included and flagged.
    // The member number tells staff who wrote it; no emails.
    async communityPosts(limit: number) {
      const rows = check(await admin.from("community_posts")
        .select("id, body, created_at, hidden_at, members!community_posts_member_id_fkey(clubfit_member_id, nickname, first_name), season_missions(title), high_fives(count)")
        .order("created_at", { ascending: false }).limit(limit)) ?? [];
      return rows.map((row) => {
        const member = row.members as { clubfit_member_id: string | null; nickname: string | null; first_name: string | null } | null;
        const mission = row.season_missions as { title: string } | null;
        const fives = row.high_fives as { count: number }[] | null;
        return {
          id: row.id,
          memberNumber: member?.clubfit_member_id ?? null,
          displayName: member?.nickname?.trim() || member?.first_name?.trim() || "Member",
          createdAt: new Date(row.created_at).toISOString(),
          body: row.body,
          ...(mission?.title ? { missionTitle: mission.title } : {}),
          highFives: fives?.[0]?.count ?? 0,
          hidden: row.hidden_at !== null,
        };
      });
    },
    async gymTimeZone(): Promise<string> {
      const settings = check(await admin.from("settings").select("timezone").single());
      return settings?.timezone ?? "Australia/Melbourne";
    },
    // Claims a request id. Returns the stored answer when it was already used,
    // "conflict" when the id was used for a different request, "pending" while
    // another attempt is running, or null when this caller should do the work.
    // Retrying after an outage, or after an attempt that died (over 2 minutes
    // with no answer), is a single conditional update, so only one caller wins.
    async claimRequest(requestId: string, action: "link" | "unlink", memberId: string, bodyHash: string): Promise<{ response: Json } | "pending" | "conflict" | null> {
      const inserted = await admin.from("admin_requests").insert({ request_id: requestId, action, member_id: memberId, body_hash: bodyHash });
      if (!inserted.error) return null;
      if ((inserted.error as { code?: string }).code !== "23505") throw inserted.error;
      const existing = check(await admin.from("admin_requests").select("action, member_id, body_hash, response, created_at").eq("request_id", requestId).single());
      if (!existing) return "pending";
      if (existing.action !== action || existing.member_id !== memberId || existing.body_hash !== bodyHash) return "conflict";
      const response = existing.response as { retry?: boolean } | null;
      if (response && !response.retry) return { response: existing.response as Json };
      const now = new Date();
      const reclaim = admin.from("admin_requests").update({ response: null, created_at: now.toISOString() }).eq("request_id", requestId);
      const won = response?.retry
        ? await reclaim.filter("response->>retry", "eq", "true").select("request_id")
        : await reclaim.is("response", null).lt("created_at", new Date(now.getTime() - 120_000).toISOString()).select("request_id");
      if (won.error) throw won.error;
      return (won.data ?? []).length > 0 ? null : "pending";
    },
    async finishRequest(requestId: string, response: Json) {
      check(await admin.from("admin_requests").update({ response }).eq("request_id", requestId));
    },
    async audit(actor: Actor, action: string, memberId: string, details: Record<string, unknown>) {
      check(await admin.from("admin_audit").insert({
        staff_name: actor.name, action, target_type: "member", target_id: memberId,
        details: { staffId: actor.staffId, ...details } as NonNullable<Json>,
      }));
    },
  };
}
export type AdminStore = ReturnType<typeof adminStore>;
