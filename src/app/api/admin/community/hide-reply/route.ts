import { adminHideReplySchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff hide a Community comment (Jimmy, 5 Dec; same shape as hiding a post):
// 200 {state:"hidden"}, 404 not_found, 409 already_hidden. The reason goes in
// the audit row with the staff member; the comment is kept, just never shown.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminHideReplySchema,
    action: "hide_reply",
    hashOf: ({ replyId, reason }) => ({ replyId, reason }),
    run: async ({ replyId, reason, actor }) => {
      const store = adminStore();
      const reply = await store.replyForHide(replyId);
      if (!reply) return { status: 404, body: { error: "not_found" } };
      if (reply.hidden) return { status: 409, body: { error: "already_hidden" } };
      const result = await store.hideReply(replyId, actor.name);
      if (result !== "hidden") return { status: 409, body: { error: "already_hidden" } };
      return { status: 200, body: { state: "hidden" }, audit: { action: "community.hide_reply", targetId: reply.memberId, details: { replyId, reason } } };
    },
  });
}
