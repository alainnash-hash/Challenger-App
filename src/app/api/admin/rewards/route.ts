import { adminRewardListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Rewards members have earned (streak milestones and the community goal), for reception to hand over
// (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?state=waiting|all&limit=  ->  { rows: [{ id, memberNumber, kind: "streak"|"goal", ref, reward, earnedAt, givenAt, givenBy }] }
//   newest first, waiting (not yet handed over) by default, at most 200.
// Rows carry the gym member number, never an email or a name, and only these two reward kinds.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminRewardListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    return reply({ rows: await adminStore().memberRewards(query.data.state, query.data.limit) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
