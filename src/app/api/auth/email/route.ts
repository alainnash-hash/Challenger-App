import { createClient } from "@/lib/supabase/server";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { isSameOriginPost, signInEmailSchema } from "@/lib/domain/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const unavailable = () => privateAuthResponse(Response.json({ error: "Email sign-in is unavailable. Please try again later." }, { status: 503 }));

export async function POST(request: Request) {
  try {
    const env = getAuthEnv();
    if (!env.emailEnabled || !env.siteUrl) return unavailable();
    if (!isSameOriginPost(request.headers.get("origin"), env.siteUrl)) {
      return privateAuthResponse(Response.json({ error: "Please submit this form from the sign-in page." }, { status: 403 }));
    }
    let input;
    try {
      input = signInEmailSchema.safeParse(await readAuthJson(request));
    } catch {
      return privateAuthResponse(Response.json({ error: "Enter a valid email address." }, { status: 400 }));
    }
    if (!input.success) return privateAuthResponse(Response.json({ error: "Enter a valid email address." }, { status: 400 }));

    const client = await createClient();
    // Supabase Auth enforces its persistent project/email limits across instances.
    const { error } = await client.auth.signInWithOtp({
      email: input.data.email,
      options: { shouldCreateUser: true, emailRedirectTo: `${env.siteUrl}/auth/callback` },
    });
    if (error?.status === 429) {
      return privateAuthResponse(Response.json({ error: "Please wait before requesting another sign-in link." }, { status: 429 }));
    }
    if (error && (!error.status || error.status >= 500)) return unavailable();
    // Keep account existence and provider-specific validation failures private.
    return privateAuthResponse(Response.json({ ok: true }));
  } catch {
    return unavailable();
  }
}
