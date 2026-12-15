import { adminReferralListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend (Nash, 15 Dec), for the staff dashboard. Read-only.
//   ?state=open|all&limit=  ->  { rows: [{ id, memberNumber, friendName, createdAt, cameInAt, cameInBy, points,
//                                  joinedMemberNumber, joinedAt, joinedBy, payoutGivenAt, payoutGivenBy, dismissedAt, dismissedBy }] }
//   newest first; open (not dismissed, payout not given yet) by default; at most 200.
// Rows carry the gym member number and the friend's name as the member typed it, never an email.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminReferralListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    return reply({ rows: await adminStore().referrals(query.data.state, query.data.limit) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
