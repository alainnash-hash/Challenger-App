import { getAuthEnv } from "@/lib/auth/env";
import { createClient } from "@/lib/supabase/server";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  let siteUrl;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* Fail closed without trusted configuration. */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) {
    return privateAuthResponse(Response.json({ error: "Sign out from your account page." }, { status: 403 }));
  }
  try {
    const client = await createClient();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (!error) return privateAuthResponse(new Response(null, { status: 303, headers: { Location: "/join?status=signed_out" } }));
  } catch {
    // Keep the session and offer a retry when sign-out cannot be confirmed.
  }
  return privateAuthResponse(new Response(null, { status: 303, headers: { Location: "/account?error=sign_out" } }));
}
