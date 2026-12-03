import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { adminLinkSchema, guardAdmin, readAdminJson, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import type { Json } from "@/lib/database.types";
import { getServerEnv } from "@/lib/env.server";
import { staffLinkMembership, type StaffLinkOutcome } from "@/lib/member/link";
import { supabaseLinkStore } from "@/lib/member/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const statusOf: Record<StaffLinkOutcome, number> = {
  linked: 200, member_not_found: 404, not_found: 404, already_linked: 409, number_taken: 409, not_current: 409, unavailable: 503,
};

// Reception links a member by member number after checking who they are.
// A repeated requestId returns the first answer and does nothing again.
export async function POST(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = adminLinkSchema.safeParse(await readAdminJson(request));
  if (!input.success) return reply({ error: "invalid" }, 400);
  const { memberId, memberNumber, actor, requestId } = input.data;

  try {
    const sync = createAhpSyncClient(getServerEnv());
    if (!sync) return reply({ error: "not_configured" }, 503);
    const admin = adminStore();
    const earlier = await admin.claimRequest(requestId, "link", memberId);
    if (earlier === "pending") return reply({ error: "in_progress" }, 409);
    if (earlier) {
      const stored = earlier.response as { status: number; body: unknown };
      return reply(stored.body, stored.status);
    }

    const { outcome, emailMatches } = await staffLinkMembership({ memberId, memberNumber, staffName: actor.name, store: supabaseLinkStore(), sync });
    const body = outcome === "linked" ? { state: "linked", memberNumber, email_matches: emailMatches ?? false } : { error: outcome };
    const status = statusOf[outcome];
    await admin.audit(actor, "member.link", memberId, { requestId, memberNumber, outcome, emailMatches: emailMatches ?? null });
    // An outage isn't a final answer: the same requestId may try again.
    await admin.finishRequest(requestId, (outcome === "unavailable" ? { retry: true } : { status, body }) as Json);
    return reply(body, status);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
