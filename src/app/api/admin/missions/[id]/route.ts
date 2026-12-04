import { z } from "zod";
import { adminMissionSchema, reply } from "@/lib/admin/http";
import { missionReply } from "@/lib/admin/missions";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Edit a mission: only while nobody has done it (409 has_completions).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return reply({ error: "not_found" }, 404);
  return adminWrite(request, {
    schema: adminMissionSchema,
    action: "mission_update",
    hashOf: ({ weekStart, title, description, place, points }) => ({ id: id.data, weekStart, title, description, place, points }),
    run: async (input) => {
      const { result } = await adminStore().saveMission(id.data, input);
      const answer = missionReply(result, id.data, false);
      return answer.status === 200 ? { ...answer, audit: { action: "mission.update", targetId: null, details: { missionId: id.data, weekStart: input.weekStart, title: input.title, points: input.points } } } : answer;
    },
  });
}
