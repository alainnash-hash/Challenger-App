import { adminCommunityGoalSchema, guardAdmin, monthStart, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The community goal (shapes agreed with Jimmy, 4 Dec).
//   GET   ->  { month, target, reward, minVisits, current, settled }   for this month, or ?month=YYYY-MM-01
//             current = the gym's check-ins so far (gym, recovery or logged visits, never clinic-only days);
//             settled = the month's reward was already awarded, so its goal is frozen.
//             A month with no goal yet answers target, reward and minVisits as null.
//   POST  {month, target, reward, minVisits, actor, requestId}  ->  200 {ok:true, state:"saved"},
//             409 {error:"settled"} for a month already awarded, 400 invalid with the field name.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const raw = new URL(request.url).searchParams.get("month");
  const month = raw === null ? undefined : monthStart.safeParse(raw);
  if (month && !month.success) return reply({ error: "invalid", field: "month" }, 400);
  try {
    const goal = await adminStore().communityGoal(month?.data);
    return goal ? reply(goal, 200) : reply({ error: "unavailable" }, 503);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminCommunityGoalSchema,
    action: "goal_set",
    hashOf: ({ month, target, reward, minVisits }) => ({ month, target, reward, minVisits }),
    run: async ({ month, target, reward, minVisits }) => {
      const result = await adminStore().setCommunityGoal({ month, target, reward, minVisits });
      if (result === "saved") return { status: 200, body: { ok: true, state: "saved" }, audit: { action: "goal.set", targetId: null, details: { month, target, reward, minVisits } } };
      if (result === "settled") return { status: 409, body: { error: "settled" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected goal answer");
    },
  });
}
