import { adminRecoveryRemoveSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff undo a member's own recovery room log (QR or app) from the dashboard (contract with the sync, 10 Dec). The log
// is kept, marked removed by staff, and its points come back off; the sync picks the removal up from the feed.
//   POST {memberNumber, day, actor, requestId}  ->  200 {ok:true, state:"removed" | "none"} | 404 {error:"not_found"} | 400 invalid
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminRecoveryRemoveSchema,
    action: "recovery_log_remove",
    hashOf: ({ memberNumber, day }) => ({ memberNumber: memberNumber.toUpperCase(), day }),
    run: async ({ memberNumber, day }) => {
      const number = memberNumber.toUpperCase();
      const result = await adminStore().removeRecoveryLog(number, day);
      if (result === "removed") return { status: 200, body: { ok: true, state: "removed" }, audit: { action: "recovery_log.remove", targetId: null, details: { memberNumber: number, day } } };
      if (result === "none") return { status: 200, body: { ok: true, state: "none" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected recovery remove answer");
    },
  });
}
