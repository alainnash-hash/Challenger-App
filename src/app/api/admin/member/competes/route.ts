import { adminCompetesSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff take a member off the competition, or put them back (Nash, 8 Dec: "use app, never compete"). Kept by ClubFit
// member number, so it holds before the person links. Staff-plan members never compete whatever this says.
//   POST {memberNumber, competes, actor, requestId}
//     ->  200 {ok:true, state:"not_competing" | "competes" | "staff_plan"} | 400 invalid
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminCompetesSchema,
    action: "competes_set",
    hashOf: ({ memberNumber, competes }) => ({ memberNumber: memberNumber.toUpperCase(), competes }),
    run: async ({ memberNumber, competes, actor }) => {
      const number = memberNumber.toUpperCase();
      const result = await adminStore().setCompetes(number, competes, actor.name);
      if (result === "not_competing" || result === "competes" || result === "staff_plan") {
        return { status: 200, body: { ok: true, state: result },
          audit: { action: "member.competes_set", targetId: null, details: { memberNumber: number, competes } } };
      }
      throw new Error("unexpected competes answer");
    },
  });
}
