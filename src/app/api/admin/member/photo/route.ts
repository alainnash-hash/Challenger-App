import { adminMemberActionSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";
import { drainPhotoQueueQuietly } from "@/lib/photos/purge";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff remove a member's profile photo (Jimmy's brief from Nash, 7 Dec). The file is queued and deleted.
//   POST {memberNumber, actor, requestId}  ->  200 {ok:true, state:"removed" | "none"} | 404 {error:"not_found"} | 400 invalid
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminMemberActionSchema,
    action: "profile_photo_remove",
    hashOf: ({ memberNumber }) => ({ memberNumber: memberNumber.toUpperCase() }),
    run: async ({ memberNumber }) => {
      const number = memberNumber.toUpperCase();
      const result = await adminStore().removeProfilePhoto(number);
      if (result === "removed") {
        await drainPhotoQueueQuietly();
        return { status: 200, body: { ok: true, state: "removed" }, audit: { action: "member.photo_remove", targetId: null, details: { memberNumber: number } } };
      }
      if (result === "none") return { status: 200, body: { ok: true, state: "none" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      throw new Error("unexpected photo remove answer");
    },
  });
}
