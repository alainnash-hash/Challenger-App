import { adminFamBonusSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring the Fam's +150: staff record that a guest joined (they have already confirmed the guest's ClubFit join date
// in the dashboard; this only records it). Shape agreed with Jimmy, 4 Dec. +150 once per NEW member, however many
// members bring the same guest; public points, not a clinic source.
//   200 {ok:true, state:"done"} | 200 {ok:true, state:"already"} (that guest has paid out before)
//   404 not_found (the member who brought them)   400 invalid (including a guest who is the member themself)
//   409 closed (before the week Bring the Fam opens or after the season) | not_joined | not_current
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminFamBonusSchema,
    action: "fam_bonus",
    hashOf: ({ memberNumber, guestMemberNumber }) => ({ memberNumber: memberNumber.toUpperCase(), guestMemberNumber: guestMemberNumber.toUpperCase() }),
    run: async ({ memberNumber, guestMemberNumber, actor }) => {
      const result = await adminStore().famSignupBonus(memberNumber, guestMemberNumber, actor.name);
      if (result === "done" || result === "already") return { status: 200, body: { ok: true, state: result } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (result === "closed" || result === "not_joined" || result === "not_current") return { status: 409, body: { error: result } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected fam bonus answer");
    },
  });
}
