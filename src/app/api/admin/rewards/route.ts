import { adminRewardListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { streakRewardsOn } from "@/lib/admin/streaks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Rewards members have earned (streak milestones and the community goal), for reception to hand over
// (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?state=waiting|all&limit=  ->  { rows: [{ id, memberNumber, kind: "streak"|"goal", ref, reward, earnedAt, givenAt, givenBy }] }
//   newest first, waiting (not yet handed over) by default, at most 200.
// Rows carry the gym member number, never an email or a name, and only these two reward kinds.
// While streak rewards are paused (STREAK_REWARDS not "on"; Nash, 7 Dec: "thats hold off for now"), only goal rows
// are listed, so reception isn't asked to hand out held ones. The rows stay as they are and come back when it's on.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminRewardListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    const rows = await adminStore().memberRewards(query.data.state, query.data.limit);
    return reply({ rows: streakRewardsOn() ? rows : rows.filter((row) => row.kind === "goal") }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
