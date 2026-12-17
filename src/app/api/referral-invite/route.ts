import { adminStore } from "@/lib/admin/store";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { referralInviteSchema } from "@/lib/referrals/invite-input";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A friend's details from a member's invite link (Bring a friend v2, Nash 17 Dec: "Short form, gym follows up").
//   POST JSON {code, firstName, lastName, email, mobile, consent: true, website: ""}
//   200 {ok:true} whatever happened (stored, already invited, the member's own email, unknown code, switched off), so
//   the page never tells anyone who is invited or who is a member | 400 {error, field} | 403 | 429 | 503
// The email and mobile are never logged.
const WINDOW_ADDRESS = 3600, MAX_PER_ADDRESS = 20;
const WINDOW_CODE = 86400, MAX_PER_CODE = 30;
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const SITE = "https://assetchallengerapp.vercel.app";

export async function POST(request: Request) {
  if (!isSameOriginPost(request.headers.get("origin"), process.env.AUTH_SITE_URL || SITE)) return json({ error: "forbidden" }, 403);
  let input;
  try {
    input = referralInviteSchema.safeParse(await readAuthJson(request));
  } catch {
    return json({ error: "invalid", field: "body" }, 400);
  }
  if (!input.success) return json({ error: "invalid", field: input.error.issues[0]?.path.join(".") || "body" }, 400);
  const { code, firstName, lastName, email, mobile, website } = input.data;
  if (website) return json({ ok: true }, 200);

  const limits = await Promise.all([
    takeRateLimit("referral-invite-address", clientAddress(request), MAX_PER_ADDRESS, WINDOW_ADDRESS),
    takeRateLimit("referral-invite-code", code, MAX_PER_CODE, WINDOW_CODE),
  ]);
  if (limits.includes("unavailable")) return json({ error: "unavailable" }, 503);
  if (limits.includes("limited")) return json({ error: "rate_limited" }, 429);
  try {
    const result = await adminStore().submitReferralInvite({ code, firstName, lastName, email, mobile });
    console.info("referral-invite", result);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
  return json({ ok: true }, 200);
}
