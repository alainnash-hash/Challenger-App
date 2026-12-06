import { z } from "zod";
import { adminArchiveSchema, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";
import { drainPhotoQueueQuietly } from "@/lib/photos/purge";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff delete a photo now (the post's words stay): 200 {state:"deleted"}, 404 not_found. The file is queued for
// deletion by the database and removed straight away (best effort; the daily run is the backstop).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return reply({ error: "not_found" }, 404);
  return adminWrite(request, {
    schema: adminArchiveSchema,
    action: "photo_delete",
    hashOf: () => ({ id: id.data }),
    run: async ({ actor }) => {
      const result = await adminStore().deletePhoto(id.data, actor.name);
      if (result !== "deleted") return { status: 404, body: { error: "not_found" } };
      await drainPhotoQueueQuietly();
      return { status: 200, body: { state: "deleted" } };
    },
  });
}
