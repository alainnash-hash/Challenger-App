import { z } from "zod";
import { adminArchiveSchema, reply } from "@/lib/admin/http";
import { missionReply } from "@/lib/admin/missions";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Archive a mission: only while nobody has done it (409 has_completions).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return reply({ error: "not_found" }, 404);
  return adminWrite(request, {
    schema: adminArchiveSchema,
    action: "mission_archive",
    hashOf: () => ({ id: id.data }),
    run: async () => {
      const answer = missionReply(await adminStore().archiveMission(id.data), id.data, false);
      return answer.status === 200 ? { ...answer, audit: { action: "mission.archive", targetId: null, details: { missionId: id.data } } } : answer;
    },
  });
}
