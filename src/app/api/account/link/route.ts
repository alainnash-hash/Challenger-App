import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { getServerEnv, selfLinkEnabled } from "@/lib/env.server";
import { hasVerifiedEmail } from "@/lib/auth/verified-email";
import { linkMembership } from "@/lib/member/link";
import { supabaseLinkStore } from "@/lib/member/store";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// "Link my membership" on the Account page: a plain form POST that returns to
// the Account page with the outcome. Only the signed-in member's own verified
// email is used; nothing in the request chooses who is linked. The Join page also calls it by script right after a
// first sign-in (Accept: application/json), then joins, so scanning the QR is all it takes (Nash, 10 Dec).
export async function POST(request: Request) {
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
  const back = (outcome: string) => privateAuthResponse(wantsJson ? Response.json({ outcome })
    : new Response(null, { status: 303, headers: { Location: `/account?link=${outcome}` } }));
  let siteUrl;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* Fail closed without trusted configuration. */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) {
    return privateAuthResponse(Response.json({ error: "Link your membership from your account page." }, { status: 403 }));
  }
  try {
    if (!selfLinkEnabled(getServerEnv())) return back("not_configured");
    const { data, error } = await (await createClient()).auth.getUser();
    if (error || !data.user) return privateAuthResponse(wantsJson ? Response.json({ outcome: "signed_out" }, { status: 401 })
      : new Response(null, { status: 303, headers: { Location: "/join" } }));
    if (!data.user.email) return back("unavailable");
    // Only an email proven with a sign-in code may be used to link.
    if (!hasVerifiedEmail(data.user)) return back("reverify");

    const limit = await takeRateLimit("account-link", data.user.id, 5, 900);
    if (limit !== "ok") return back(limit === "limited" ? "limited" : "unavailable");

    const outcome = await linkMembership({
      userId: data.user.id,
      email: data.user.email,
      store: supabaseLinkStore(),
      sync: createAhpSyncClient(getServerEnv()),
    });
    return back(outcome);
  } catch {
    return back("unavailable");
  }
}
