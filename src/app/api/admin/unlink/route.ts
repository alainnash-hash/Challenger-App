import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { adminUnlinkSchema, guardAdmin, readAdminJson, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import type { Json } from "@/lib/database.types";
import { createHash } from "node:crypto";
import { getServerEnv } from "@/lib/env.server";
import { staffUnlinkMembership } from "@/lib/member/link";
import { drainPhotoQueueQuietly } from "@/lib/photos/purge";
import { supabaseLinkStore } from "@/lib/member/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Linking makes several calls to ahp-sync and loads past visits.
export const maxDuration = 60;

// Undoes a link (a wrong one, say): ahp-sync stops sending, then the member's
// days and points are taken back. A repeated requestId returns the first answer.
export async function POST(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = adminUnlinkSchema.safeParse(await readAdminJson(request));
  if (!input.success) return reply({ error: "invalid" }, 400);
  const { memberId, actor, requestId, reason } = input.data;

  let claimed = false;
  try {
    const sync = createAhpSyncClient(getServerEnv());
    if (!sync) return reply({ error: "not_configured" }, 503);
    const admin = adminStore();
    const bodyHash = createHash("sha256").update(JSON.stringify({ memberId, reason })).digest("hex");
    const earlier = await admin.claimRequest(requestId, "unlink", memberId, bodyHash);
    if (earlier === "pending") return reply({ error: "in_progress" }, 409);
    if (earlier === "conflict") return reply({ error: "request_id_conflict" }, 409);
    claimed = true;
    if (earlier) {
      const stored = earlier.response as { status: number; body: unknown };
      return reply(stored.body, stored.status);
    }

    const { outcome, previousMemberNumber } = await staffUnlinkMembership({ memberId, requestId, store: supabaseLinkStore(), sync });
    const status = outcome === "unlinked" ? 200 : outcome === "member_not_found" ? 404 : 503;
    const body = outcome === "unlinked" ? { state: "unlinked", ...(previousMemberNumber ? { previousMemberNumber } : {}) } : { error: outcome };
    // The member's photos were removed with the link and their files queued; clear them now (best effort, the daily run is the backstop).
    if (outcome === "unlinked") await drainPhotoQueueQuietly();
    await admin.audit(actor, "member.unlink", memberId, { requestId, reason, outcome, previousMemberNumber: previousMemberNumber ?? null });
    await admin.finishRequest(requestId, (outcome === "unavailable" ? { retry: true } : { status, body }) as Json);
    return reply(body, status);
  } catch {
    // Any failure (an audit write too) leaves the id free to retry, never stuck (H1).
    if (claimed) {
      try { await adminStore().finishRequest(requestId, { retry: true }); } catch { /* the 2-minute reclaim still frees it */ }
    }
    return reply({ error: "unavailable" }, 503);
  }
}
