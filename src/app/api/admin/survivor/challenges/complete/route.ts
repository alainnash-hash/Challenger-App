import { adminChallengeCompleteSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff tick a challenge for a member: Bring the Fam (week 5, proof "staff") or 2027 Game Plan (week 6, proof
// "goals"), shape agreed with Jimmy, 4 Dec. +50 on the ledger with the same key the member route uses, once.
//   200 {ok:true, state:"done"} | 200 {ok:true, state:"already"}
//   404 not_found (mission, member or season)   400 invalid
//   409 not_challenge (a challenge the member does themself) | not_joined | not_current | not_open (its week hasn't started)
// A repeated requestId gets the first answer; the same id for another tick is refused. The database function writes
// the audit row (staff name, member number, week, note) in the same transaction as the points.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminChallengeCompleteSchema,
    action: "challenge_complete",
    hashOf: ({ mission, memberNumber, note }) => ({ mission, memberNumber: memberNumber.toUpperCase(), note: note ?? null }),
    run: async ({ mission, memberNumber, note, actor }) => {
      const result = await adminStore().challengeComplete(mission, memberNumber, actor.name, note || null);
      if (result === "done" || result === "already") return { status: 200, body: { ok: true, state: result } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (result === "not_challenge" || result === "not_joined" || result === "not_current" || result === "not_open") return { status: 409, body: { error: result } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected challenge answer");
    },
  });
}
