import { adminShareReviewSchema, guardAdmin, invalidField, readAdminJson, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff mark a story share Seen, or take its points back (shape agreed with Jimmy, 4 Dec):
//   200 { ok, id, reviewState, pointsReversed }
//   400 { error: "invalid", field }   404 { error: "not_found" }   409 { error: "already_reversed" }
//   409 { error: "request_id_conflict" }   409 { error: "in_progress" }
// The requestId is claimed inside the database function (same transaction as the
// ledger write), so a retry gets the first answer, points included, and the same
// id with another body is refused. That is why this route does not use adminWrite.
export async function POST(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const input = adminShareReviewSchema.safeParse(await readAdminJson(request));
  if (!input.success) return invalidField(input.error);
  try {
    const { id, action, note, actor, requestId } = input.data;
    const done = await adminStore().reviewShare({ id, action, note: note || null, actor: actor.name, requestId });
    switch (done.result) {
      case "ok": return reply({ ok: true, id: done.id, reviewState: done.reviewState, pointsReversed: done.pointsReversed }, 200);
      case "already_reversed": return reply({ error: "already_reversed" }, 409);
      case "not_found": return reply({ error: "not_found" }, 404);
      case "request_id_conflict": return reply({ error: "request_id_conflict" }, 409);
      case "in_progress": return reply({ error: "in_progress" }, 409);
      case "invalid": return reply({ error: "invalid", field: "body" }, 400);
      default: return reply({ error: "unavailable" }, 503);
    }
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
