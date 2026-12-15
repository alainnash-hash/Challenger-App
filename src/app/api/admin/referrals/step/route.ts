import { adminReferralStepSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend (Nash, 15 Dec): one staff step on one referral, from the dashboard.
//   POST {id, step, memberNumber?, actor, requestId}
//     step: came_in (the friend trained: +100 to the member) | undo_came_in | joined (memberNumber: the friend's new
//           number; one referrer per new member) | payout_given | dismiss (a mistaken or duplicate name)
//   200 {ok:true, state:"done"|"already"} | 404 not_found | 400 invalid | 409 taken | not_joined | dismissed
// A repeated requestId gets the first answer. Audited as referral.<step>, with the referral's id only.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminReferralStepSchema,
    action: "referral_step",
    hashOf: ({ id, step, memberNumber }) => ({ id, step, memberNumber: memberNumber?.toUpperCase() ?? null }),
    run: async ({ id, step, memberNumber, actor }) => {
      const result = await adminStore().referralStep(id, step, memberNumber?.toUpperCase() ?? null, actor.name);
      if (result === "done") return { status: 200, body: { ok: true, state: "done" }, audit: { action: `referral.${step}`, targetId: null, details: { referralId: id } } };
      if (result === "already") return { status: 200, body: { ok: true, state: "already" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (result === "taken" || result === "not_joined" || result === "dismissed") return { status: 409, body: { error: result } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected referral answer");
    },
  });
}
