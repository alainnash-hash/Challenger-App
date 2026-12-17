import { adminReferralInviteStepSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend v2 (Nash, 17 Dec): one step from the sync on one friend's invite. Contract: docs/referral-invites-contract.md.
//   POST {id, step, memberNumber?, joinedOn?, actor, requestId}
//     not_new       the friend was already, or once, a member: no lead, no points
//     lead_created  the friend is new and is now a GHL lead
//     joined        memberNumber + joinedOn (the day their full membership started, by the invite's last day)
//     confirmed     still a member 14+ days after joining: the member gets +200
//     cancelled     left within the 14 days: no points
//   200 {ok:true, state:"done"|"already"} | 404 not_found | 400 invalid | 409 taken | wrong_state | expired | too_soon
// A repeated requestId gets the first answer. Audited as referral_invite.<step>, with the invite's id only.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminReferralInviteStepSchema,
    action: "referral_invite_step",
    hashOf: ({ id, step, memberNumber, joinedOn }) => ({ id, step, memberNumber: memberNumber?.toUpperCase() ?? null, joinedOn: joinedOn ?? null }),
    run: async ({ id, step, memberNumber, joinedOn, actor }) => {
      const result = await adminStore().referralInviteStep(id, step, memberNumber?.toUpperCase() ?? null, joinedOn ?? null, actor.name);
      if (result === "done") return { status: 200, body: { ok: true, state: "done" }, audit: { action: `referral_invite.${step}`, targetId: null, details: { inviteId: id } } };
      if (result === "already") return { status: 200, body: { ok: true, state: "already" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (["taken", "wrong_state", "expired", "too_soon"].includes(result)) return { status: 409, body: { error: result } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected referral invite answer");
    },
  });
}
