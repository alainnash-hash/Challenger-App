import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { adminUnlinkSchema, guardAdmin, readAdminJson, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import type { Json } from "@/lib/database.types";
import { getServerEnv } from "@/lib/env.server";
import { staffUnlinkMembership } from "@/lib/member/link";
import { supabaseLinkStore } from "@/lib/member/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Undoes a link (a wrong one, say): ahp-sync stops sending, then the member's
// days and points are taken back. A repeated requestId returns the first answer.
export async function POST(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = adminUnlinkSchema.safeParse(await readAdminJson(request));
  if (!input.success) return reply({ error: "invalid" }, 400);
  const { memberId, actor, requestId, reason } = input.data;

  try {
    const sync = createAhpSyncClient(getServerEnv());
    if (!sync) return reply({ error: "not_configured" }, 503);
    const admin = adminStore();
    const earlier = await admin.claimRequest(requestId, "unlink", memberId);
    if (earlier === "pending") return reply({ error: "in_progress" }, 409);
    if (earlier) {
      const stored = earlier.response as { status: number; body: unknown };
      return reply(stored.body, stored.status);
    }

    const { outcome, previousMemberNumber } = await staffUnlinkMembership({ memberId, requestId, store: supabaseLinkStore(), sync });
    const status = outcome === "unlinked" ? 200 : outcome === "member_not_found" ? 404 : 503;
    const body = outcome === "unlinked" ? { state: "unlinked", ...(previousMemberNumber ? { previousMemberNumber } : {}) } : { error: outcome };
    await admin.audit(actor, "member.unlink", memberId, { requestId, reason, outcome, previousMemberNumber: previousMemberNumber ?? null });
    await admin.finishRequest(requestId, (outcome === "unavailable" ? { retry: true } : { status, body }) as Json);
    return reply(body, status);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
