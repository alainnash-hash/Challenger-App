import { adminReferralStepSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend v2 (Nash, 17-18 Dec): staff hand over the gym's free session for a friend who signed up, and tick it;
// or take the member's points back when the friend cancelled and was refunded.
//   POST {id, step: "payout_given" | "undo_payout" | "take_back", actor, requestId}
//   200 {ok:true, state:"done"|"already"} | 404 not_found | 400 invalid | 409 not_joined
// A repeated requestId gets the first answer. Audited as referral.<step>, with the invite's id only.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminReferralStepSchema,
    action: "referral_step",
    hashOf: ({ id, step }) => ({ id, step }),
    run: async ({ id, step, actor }) => {
      const result = await adminStore().referralRewardStep(id, step, actor.name);
      if (result === "done") return { status: 200, body: { ok: true, state: "done" }, audit: { action: `referral.${step}`, targetId: null, details: { inviteId: id } } };
      if (result === "already") return { status: 200, body: { ok: true, state: "already" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (result === "not_joined") return { status: 409, body: { error: result } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected referral answer");
    },
  });
}
