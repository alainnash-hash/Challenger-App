import { adminRewardListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { rewardKindOn } from "@/lib/admin/streaks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Rewards members have earned (streak milestones and the community goal), for reception to hand over
// (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?state=waiting|all&limit=  ->  { rows: [{ id, memberNumber, kind: "streak"|"goal", ref, reward, earnedAt, givenAt, givenBy }] }
//   newest first, waiting (not yet handed over) by default, at most 200.
// Rows carry the gym member number, never an email or a name, and only these two reward kinds.
// Hand-outs are paused per kind (STREAK_REWARDS / GOAL_REWARDS, each off unless "on"; Nash, 7 Dec: "thats hold off
// for now", "just pause the staff"): a paused kind isn't listed, so reception isn't asked to hand it out. The rows
// stay as they are and come back when the flag is on.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminRewardListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    const rows = await adminStore().memberRewards(query.data.state, query.data.limit);
    return reply({ rows: rows.filter((row) => rewardKindOn(row.kind)) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
