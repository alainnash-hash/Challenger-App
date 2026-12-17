import "server-only";

import { createHash } from "node:crypto";
import type { z } from "zod";
import type { Json } from "@/lib/database.types";
import { guardAdmin, readAdminJson, reply } from "./http";
import { adminStore, type Actor } from "./store";

// One staff write from the dashboard, the same way every time (as link and
// unlink do): admin guard, checked body, the requestId claimed so a retry gets
// the first answer, the work, an audit row, and the answer stored. Any failure
// frees the requestId for a retry rather than leaving it stuck.
export type WriteResult = { status: number; body: Record<string, unknown>; audit?: { action: string; targetId: string | null; details: Record<string, unknown> } };
type Action = "hide_post" | "hide_reply" | "mission_create" | "mission_update" | "mission_archive" | "workout_create" | "workout_archive" | "bonus_points" | "photo_delete" | "photo_approve" | "reward_given" | "goal_set" | "challenge_complete" | "fam_bonus" | "display_name_reset" | "profile_photo_remove" | "competes_set" | "tv_announcement_save" | "tv_announcement_delete" | "recovery_log_remove" | "referral_step" | "referral_invite_step";

export async function adminWrite<S extends z.ZodType<{ actor: Actor; requestId: string }>>(request: Request, options: {
  schema: S;
  action: Action;
  // What the requestId must keep meaning: a reused id with other contents is refused.
  hashOf: (input: z.infer<S>) => unknown;
  run: (input: z.infer<S>) => Promise<WriteResult>;
}): Promise<Response> {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = options.schema.safeParse(await readAdminJson(request));
  if (!input.success) return reply({ error: "invalid" }, 400);
  const { actor, requestId } = input.data;

  let claimed = false;
  try {
    const store = adminStore();
    const bodyHash = createHash("sha256").update(JSON.stringify(options.hashOf(input.data))).digest("hex");
    const earlier = await store.claimRequest(requestId, options.action, null, bodyHash);
    if (earlier === "pending") return reply({ error: "in_progress" }, 409);
    if (earlier === "conflict") return reply({ error: "request_id_conflict" }, 409);
    claimed = true;
    if (earlier) {
      const stored = earlier.response as { status: number; body: unknown };
      return reply(stored.body, stored.status);
    }
    const result = await options.run(input.data);
    if (result.audit) await store.audit(actor, result.audit.action, result.audit.targetId, { requestId, ...result.audit.details });
    await store.finishRequest(requestId, { status: result.status, body: result.body } as Json);
    return reply(result.body, result.status);
  } catch {
    if (claimed) {
      try { await adminStore().finishRequest(requestId, { retry: true }); } catch { /* the 2-minute reclaim still frees it */ }
    }
    return reply({ error: "unavailable" }, 503);
  }
}
