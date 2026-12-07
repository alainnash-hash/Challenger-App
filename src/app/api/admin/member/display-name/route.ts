import { adminMemberActionSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff reset a member's display name (Jimmy's brief from Nash, 7 Dec). There is no last name in the app, so the
// member shows as their first name again. The database keeps the old and new name and who did it.
//   POST {memberNumber, actor, requestId}  ->  200 {ok:true, state:"reset"} | 404 {error:"not_found"} | 400 invalid
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminMemberActionSchema,
    action: "display_name_reset",
    hashOf: ({ memberNumber }) => ({ memberNumber: memberNumber.toUpperCase() }),
    run: async ({ memberNumber, actor }) => {
      const number = memberNumber.toUpperCase();
      const result = await adminStore().resetDisplayName(number, actor.name);
      if (result === "reset") return { status: 200, body: { ok: true, state: "reset" }, audit: { action: "member.display_name_reset", targetId: null, details: { memberNumber: number } } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected display name reset answer");
    },
  });
}
