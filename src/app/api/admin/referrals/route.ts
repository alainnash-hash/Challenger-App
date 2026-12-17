import { adminReferralListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend v2 (Nash, 17 Dec: "Dashboard list"), for the staff dashboard. Read-only.
//   ?state=due|all&limit=  ->  { rows: [{ id, memberNumber, friendFirstName, state, createdAt, joinedOn, confirmedAt,
//                                  payoutGivenAt, payoutGivenBy }] }
//   due (default): the friend joined and stayed 14 days, the member has their +200, and the gym's own reward hasn't
//   been handed over yet. all: every friend who joined. Newest first, at most 200.
// Member numbers and the friend's first name only, never an email or a mobile.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminReferralListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    return reply({ rows: await adminStore().referralRewards(query.data.state, query.data.limit) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
