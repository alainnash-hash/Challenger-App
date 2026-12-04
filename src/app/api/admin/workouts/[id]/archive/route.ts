import { z } from "zod";
import { adminArchiveSchema, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Archive a coach workout: it disappears for its members; done ones keep their points.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return reply({ error: "not_found" }, 404);
  return adminWrite(request, {
    schema: adminArchiveSchema,
    action: "workout_archive",
    hashOf: () => ({ id: id.data }),
    run: async () => {
      const result = await adminStore().archiveWorkout(id.data);
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result !== "archived") throw new Error("unexpected workout result");
      return { status: 200, body: { state: "archived" }, audit: { action: "workout.archive", targetId: null, details: { workoutId: id.data } } };
    },
  });
}
