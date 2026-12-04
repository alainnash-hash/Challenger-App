import { adminBonusSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Staff set the weekly top-3 bonus for the running season (shape agreed with
// Jimmy, 4 Dec): { points: [1st, 2nd, 3rd], actor, requestId } ->
// { ok: true, points, requestId }. Weeks already awarded keep what they paid.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminBonusSchema,
    action: "bonus_points",
    hashOf: ({ points }) => ({ points }),
    run: async ({ points, requestId }) => {
      const saved = await adminStore().setBonusPoints(points);
      if (saved.result === "updated") {
        const now = saved.points ?? points;
        return { status: 200, body: { ok: true, points: now, requestId }, audit: { action: "bonus.update", targetId: null, details: { points: now } } };
      }
      if (saved.result === "no_season") return { status: 409, body: { error: "no_season" } };
      if (saved.result === "invalid") return { status: 400, body: { error: "invalid", field: "points" } };
      return { status: 503, body: { error: "unavailable" } };
    },
  });
}
