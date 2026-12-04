import "server-only";

import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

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
