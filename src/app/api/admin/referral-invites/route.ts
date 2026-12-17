import { adminReferralInviteListSchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Bring a friend v2 (Nash, 17 Dec), for the sync. Read-only. Contract: docs/referral-invites-contract.md.
//   ?state=new|lead_created|joined&limit=  ->  { rows: [{ id, referrerNumber, firstName, lastName, email, mobile,
//                                               createdAt, expiresAt, state, joinedMemberNumber, joinedOn }] }
//   new (default): to check against the member list and make a lead. lead_created: to watch for a join. joined: to
//   confirm 14 days later. Newest first, at most 200. Email and mobile are null once erased.
// The log says only how many rows went out, never a name, email or mobile.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const query = adminReferralInviteListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined });
  if (!query.success) return invalidField(query.error);
  try {
    const rows = await adminStore().referralInvites(query.data.state, query.data.limit);
    console.info("referral-invites", query.data.state, rows.length);
    return reply({ rows }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
