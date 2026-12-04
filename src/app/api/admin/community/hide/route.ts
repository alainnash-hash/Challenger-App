import { adminHideSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff hide a Community post (shape agreed with Jimmy, 4 Dec): 200
// {state:"hidden"}, 404 not_found, 409 already_hidden. The reason goes in the
// audit row with the staff member; the post itself is kept, just never shown.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminHideSchema,
    action: "hide_post",
    hashOf: ({ postId, reason }) => ({ postId, reason }),
    run: async ({ postId, reason, actor }) => {
      const store = adminStore();
      const post = await store.postForHide(postId);
      if (!post) return { status: 404, body: { error: "not_found" } };
      if (post.hidden) return { status: 409, body: { error: "already_hidden" } };
      const result = await store.hidePost(postId, actor.name);
      if (result !== "hidden") return { status: 409, body: { error: "already_hidden" } };
      return { status: 200, body: { state: "hidden" }, audit: { action: "community.hide_post", targetId: post.memberId, details: { postId, reason } } };
    },
  });
}
