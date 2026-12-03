import "server-only";

import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

// Database side of the staff dashboard's admin API, with the server key.
export type QueueEntry = { id: string; email: string; firstName?: string; issue: string; checkedAt: string | null; createdAt: string };
export type Actor = { staffId: string; name: string };

export function adminStore(admin = createAdminClient()) {
  const check = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };
  return {
    // Members sent to reception, newest first. Only the sign-in email and a
    // first name the member typed themselves (their nickname); nothing else.
    async linkQueue(): Promise<QueueEntry[]> {
      const rows = check(await admin.from("members").select("id, email, nickname, link_issue, link_checked_at, created_at")
        .neq("status", "active").not("link_issue", "is", null).order("link_checked_at", { ascending: false }).limit(200)) ?? [];
      return rows.map((row) => ({
        id: row.id, email: row.email, issue: row.link_issue as string, checkedAt: row.link_checked_at, createdAt: row.created_at,
        ...(row.nickname ? { firstName: row.nickname } : {}),
      }));
    },
    // Claims a request id. Returns the stored answer when it was already used,
    // "pending" when the first try is still running, or null when it's new.
    async claimRequest(requestId: string, action: "link" | "unlink", memberId: string): Promise<{ response: Json } | "pending" | null> {
      const inserted = await admin.from("admin_requests").insert({ request_id: requestId, action, member_id: memberId });
      if (!inserted.error) return null;
      if ((inserted.error as { code?: string }).code !== "23505") throw inserted.error;
      const existing = check(await admin.from("admin_requests").select("response").eq("request_id", requestId).single());
      // An earlier try that hit an outage left { retry: true }: run it again.
      const response = existing?.response as { retry?: boolean } | null | undefined;
      if (response?.retry) return null;
      return existing?.response ? { response: existing.response } : "pending";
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
