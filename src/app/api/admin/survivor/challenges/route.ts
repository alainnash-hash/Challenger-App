import { adminChallengeListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Who is done and who is waiting for one challenge week (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?week=1..6&state=waiting|done|all&limit=
//   ->  { mission: {id, week, title, proof, points, unlocksOn}, counts: {joined, done, waiting},
//         rows: [{ memberNumber, done, completedOn, goalsSet }] }
// week defaults to the current week; state defaults to all; limit to 100 (at most 200). Done members come first,
// the newest tick first. Rows are members who joined the season, by gym member number only. goalsSet is true or
// false for the "goals" challenge (has the member entered their three goals) and null for every other one; the
// goals themselves are never in this list.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminChallengeListSchema.safeParse({ week: params.get("week") ?? undefined, state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    const result = await adminStore().challengeWeek(query.data.week ?? null, query.data.state, query.data.limit);
    if (result === "invalid") return reply({ error: "invalid" }, 400);
    return result ? reply(result, 200) : reply({ error: "not_found" }, 404);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
