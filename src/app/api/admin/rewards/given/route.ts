import { adminRewardGivenSchema } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { rewardKindOn } from "@/lib/admin/streaks";
import { adminWrite } from "@/lib/admin/write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Reception hands a reward over (shape agreed with Jimmy, 4 Dec): 200 {ok:true, state:"given"} the first time,
// 200 {ok:true, state:"already"} when it was handed over before (nothing changes, the first staff name stays),
// 404 not_found, 400 invalid. A repeated requestId gets the first answer; the same id with a different reward is
// refused. Audited as rewards.given, with the reward's id and no member data.
// A reward of a paused kind (STREAK_REWARDS / GOAL_REWARDS not "on") is refused: 409 held, nothing changes.
export async function POST(request: Request) {
  return adminWrite(request, {
    schema: adminRewardGivenSchema,
    action: "reward_given",
    hashOf: ({ id }) => ({ id }),
    run: async ({ id, actor }) => {
      const store = adminStore();
      const kind = await store.rewardKind(id);
      if (kind !== null && !rewardKindOn(kind)) return { status: 409, body: { error: "held" } };
      const result = await store.rewardGiven(id, actor.name);
      if (result === "given") return { status: 200, body: { ok: true, state: "given" }, audit: { action: "rewards.given", targetId: null, details: { rewardId: id } } };
      if (result === "already") return { status: 200, body: { ok: true, state: "already" } };
      if (result === "not_found") return { status: 404, body: { error: "not_found" } };
      if (result === "invalid") return { status: 400, body: { error: "invalid" } };
      // Anything else is an outage: throw, so the requestId is freed for a retry rather than stored.
      throw new Error("unexpected reward answer");
    },
  });
}
