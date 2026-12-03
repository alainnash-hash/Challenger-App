import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { adminLinkSchema, guardAdmin, readAdminJson, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import type { Json } from "@/lib/database.types";
import { createHash } from "node:crypto";
import { getServerEnv } from "@/lib/env.server";
import { staffLinkMembership, type StaffLinkOutcome } from "@/lib/member/link";
import { supabaseLinkStore } from "@/lib/member/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Linking makes several calls to ahp-sync and loads past visits.
export const maxDuration = 60;

const statusOf: Record<StaffLinkOutcome, number> = {
  linked: 200, member_not_found: 404, not_found: 404, already_linked: 409, number_taken: 409, not_current: 409, unavailable: 503,
  in_progress: 409, member_changed: 409,
};

// Reception links a member by member number after checking who they are.
// A repeated requestId returns the first answer and does nothing again.
export async function POST(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = adminLinkSchema.safeParse(await readAdminJson(request));
  if (!input.success) return reply({ error: "invalid" }, 400);
  const { memberId, memberNumber, actor, requestId } = input.data;

  let claimed = false;
  try {
    const sync = createAhpSyncClient(getServerEnv());
    if (!sync) return reply({ error: "not_configured" }, 503);
    const admin = adminStore();
    const bodyHash = createHash("sha256").update(JSON.stringify({ memberId, memberNumber })).digest("hex");
    const earlier = await admin.claimRequest(requestId, "link", memberId, bodyHash);
    if (earlier === "pending") return reply({ error: "in_progress" }, 409);
    if (earlier === "conflict") return reply({ error: "request_id_conflict" }, 409);
    claimed = true;
    if (earlier) {
      const stored = earlier.response as { status: number; body: unknown };
      return reply(stored.body, stored.status);
    }

    const { outcome, emailMatches, holderMemberId } = await staffLinkMembership({ memberId, memberNumber, staffName: actor.name, store: supabaseLinkStore(), sync });
    const body = outcome === "linked" ? { state: "linked", memberNumber, email_matches: emailMatches ?? false }
      : outcome === "number_taken" && holderMemberId ? { error: outcome, holderMemberId } : { error: outcome };
    const status = statusOf[outcome];
    await admin.audit(actor, "member.link", memberId, { requestId, memberNumber, outcome, emailMatches: emailMatches ?? null });
    // An outage isn't a final answer: the same requestId may try again.
    // An outage, or another attempt still running, isn't a final answer: the same requestId may try again.
    const retryable = outcome === "unavailable" || outcome === "in_progress";
    await admin.finishRequest(requestId, (retryable ? { retry: true } : { status, body }) as Json);
    return reply(body, status);
  } catch {
    // Any failure (an audit write too) leaves the id free to retry, never stuck (H1).
    if (claimed) {
      try { await adminStore().finishRequest(requestId, { retry: true }); } catch { /* the 2-minute reclaim still frees it */ }
    }
    return reply({ error: "unavailable" }, 503);
  }
}
