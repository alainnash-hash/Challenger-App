import { adminWorkoutSchema, guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Coach workouts (shapes agreed with Jimmy, 4 Dec). GET lists titles and counts
// only: a coach's note can touch health, so it is never returned here.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    return reply(await adminStore().workouts(), 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminWorkoutSchema,
    action: "workout_create",
    hashOf: ({ title, coachName, note, dueOn, points, exercises, assignTo }) => ({ title, coachName, note, dueOn, points, exercises, assignTo }),
    run: async (input) => {
      const created = await adminStore().createWorkout({
        title: input.title, coachName: input.coachName, note: input.note || null, dueOn: input.dueOn, points: input.points,
        exercises: input.exercises, memberNumbers: "all" in input.assignTo ? null : input.assignTo.memberNumbers, staffName: input.actor.name,
      });
      if (created.result === "invalid") return { status: 400, body: { error: "invalid" } };
      if (created.result !== "created" || !created.id) throw new Error("unexpected workout result");
      // The database writes the audit row (without the note).
      return { status: 201, body: { id: created.id, assigned: created.assigned, notFound: created.notFound } };
    },
  });
}
