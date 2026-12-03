import { createClient } from "@/lib/supabase/server";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { isSameOriginPost, signInCodeSchema } from "@/lib/domain/auth";
import { recordVerifiedEmail } from "@/lib/auth/verified-email";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A code has at least a million values (8 digits on the hosted project), so guesses are capped hard: five tries
// per address per 15 minutes stops guessing, and the per-network limit stops
// one device working through many addresses.
const WINDOW_SECONDS = 900;
const MAX_PER_EMAIL = 5;
const MAX_PER_ADDRESS = 30;

const json = (body: unknown, status = 200) => privateAuthResponse(Response.json(body, { status }));
const unavailable = () => json({ error: "Sign-in is unavailable. Please try again later." }, 503);

export async function POST(request: Request) {
  try {
    const env = getAuthEnv();
    if (!env.emailEnabled || !env.siteUrl) return unavailable();
    if (!isSameOriginPost(request.headers.get("origin"), env.siteUrl)) {
      return json({ error: "Please submit this form from the sign-in page." }, 403);
    }
    let input;
    try {
      input = signInCodeSchema.safeParse(await readAuthJson(request));
    } catch {
      return json({ error: "Enter the code from your email." }, 400);
    }
    if (!input.success) return json({ error: "Enter the code from your email." }, 400);

    const limits = await Promise.all([
      takeRateLimit("auth-code-address", clientAddress(request), MAX_PER_ADDRESS, WINDOW_SECONDS),
      takeRateLimit("auth-code-recipient", input.data.email, MAX_PER_EMAIL, WINDOW_SECONDS),
    ]);
    if (limits.includes("unavailable")) return unavailable();
    if (limits.includes("limited")) return json({ error: "Too many tries. Request a new code in 15 minutes." }, 429);

    const client = await createClient();
    // On success the server client writes the session cookies to this response.
    const { data, error } = await client.auth.verifyOtp({ email: input.data.email, token: input.data.code, type: "email" });
    if (error?.status === 429) return json({ error: "Too many tries. Request a new code in 15 minutes." }, 429);
    if (error && (!error.status || error.status >= 500)) return unavailable();
    if (error || !data.session) return json({ error: "That code didn’t work. Check it, or request a new one." }, 400);
    // The code proved this inbox: remember it for linking. If this fails the
    // member is still signed in; linking will ask them to sign in again.
    if (data.user?.email) await recordVerifiedEmail(data.user.id, data.user.email).catch(() => undefined);
    return json({ ok: true });
  } catch {
    return unavailable();
  }
}
