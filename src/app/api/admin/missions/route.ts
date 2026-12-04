import { adminMissionSchema, guardAdmin, reply } from "@/lib/admin/http";
import { missionReply } from "@/lib/admin/missions";
import { adminStore } from "@/lib/admin/store";
import { seasonSummary } from "@/lib/admin/survivor-overview";
import { adminWrite } from "@/lib/admin/write";
import { localDate } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The missions builder (shapes agreed with Jimmy, 4 Dec). GET lists the season's
// live missions with the same season object as the overview; POST adds one.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    const found = await store.missions(today);
    if (!found) return reply({ season: null, missions: [] }, 200);
    return reply({ season: seasonSummary(found.season, today), missions: found.missions }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminMissionSchema,
    action: "mission_create",
    hashOf: ({ weekStart, title, description, place, points }) => ({ weekStart, title, description, place, points }),
    run: async (input) => {
      const { result, id } = await adminStore().saveMission(null, input);
      const answer = missionReply(result, id, true);
      return answer.status === 201 ? { ...answer, audit: { action: "mission.create", targetId: null, details: { missionId: id, weekStart: input.weekStart, title: input.title, points: input.points } } } : answer;
    },
  });
}
