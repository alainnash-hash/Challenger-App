import { createClient } from "@/lib/supabase/server";
import { getAuthEnv } from "@/lib/auth/env";
import { emailOnFile, getContactLookupEnv } from "@/lib/auth/code-delivery";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { isSameOriginPost, signInEmailSchema } from "@/lib/domain/auth";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Per 15 minutes. One address can be a whole gym on shared Wi-Fi, so it is the
// looser of the two; the per-email limit stops one inbox being flooded.
const WINDOW_SECONDS = 900;
const MAX_PER_ADDRESS = 100;
const MAX_PER_EMAIL = 5;

const NOT_ON_FILE = "We can’t find that email at AHP. Use the email you gave the gym, or ask at the desk.";
const unavailable = () => privateAuthResponse(Response.json({ error: "Sign-in is unavailable. Please try again later." }, { status: 503 }));
const slowDown = () => privateAuthResponse(Response.json({ error: "Please wait before requesting another code." }, { status: 429 }));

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

    // Both limits are counted before any email is requested. If the limiter
    // cannot answer, refuse: an unmetered send is worse than a retry.
    const limits = await Promise.all([
      takeRateLimit("auth-email-address", clientAddress(request), MAX_PER_ADDRESS, WINDOW_SECONDS),
      takeRateLimit("auth-email-recipient", input.data.email, MAX_PER_EMAIL, WINDOW_SECONDS),
    ]);
    if (limits.includes("unavailable")) return unavailable();
    // Security Watch: the account is the typed email, stored only as a keyed hash.
    const email = input.data.email;
    if (limits.includes("limited")) {
      recordSecurityEvent(request, "email_limited", { email, detail: limits[0] === "limited" ? "address" : "recipient" });
      return slowDown();
    }

    // The code only ever goes to an email the gym has as a GHL contact (the send-email hook). Check first, so
    // someone who typed another address is told so instead of waiting for a code that never comes (Nash, 10 Dec:
    // "yes"). If the check can't answer, carry on as before: the hook still sends nothing to an unknown address.
    const contacts = getContactLookupEnv();
    if (contacts) {
      const onFile = await emailOnFile(email, contacts).catch(() => null);
      if (onFile === false) {
        recordSecurityEvent(request, "email_requested", { email, detail: "not_on_file" });
        return privateAuthResponse(Response.json({ error: NOT_ON_FILE }, { status: 404 }));
      }
    }

    const client = await createClient();
    // Supabase creates the code (8 digits on the hosted project) and hands it to the send-email hook
    // (src/app/api/auth/hooks/send-email), which delivers it through GHL.
    // Supabase Auth also enforces its own project and per-email limits.
    const { error } = await client.auth.signInWithOtp({
      email: input.data.email,
      options: { shouldCreateUser: true },
    });
    if (error?.status === 429) {
      recordSecurityEvent(request, "email_limited", { email, detail: "supabase" });
      return slowDown();
    }
    if (error && (!error.status || error.status >= 500)) return unavailable();
    recordSecurityEvent(request, "email_requested", { email });
    // Keep account existence and provider-specific validation failures private.
    return privateAuthResponse(Response.json({ ok: true }));
  } catch {
    return unavailable();
  }
}
