import { z } from "zod";
import { getCodeDeliveryEnv, sendSignInCode } from "@/lib/auth/code-delivery";
import { verifyStandardWebhook } from "@/lib/security/webhook-signature";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Supabase Auth "Send Email" hook: instead of using SMTP, Supabase sends each
// sign-in code here, signed, and this route delivers it through GHL. Responses
// are always JSON, as Supabase requires; any non-2xx status fails the sign-in
// request, so the member sees "unavailable" rather than waiting for nothing.
const MAX_BODY_BYTES = 32_768; // Supabase caps hook payloads at 20 KB.
const SIGN_IN_TYPES = new Set(["magiclink", "signup", "email"]);

const payloadSchema = z.object({
  user: z.object({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)) }).passthrough(),
  email_data: z.object({ token: z.string().regex(/^\d{6,8}$/), email_action_type: z.string().min(1).max(64) }).passthrough(),
}).passthrough();

const reply = (status: number, message?: string) => Response.json(
  message ? { error: { http_code: status, message } } : {},
  { status, headers: { "Cache-Control": "no-store" } },
);

export async function POST(request: Request) {
  let env;
  try { env = getCodeDeliveryEnv(); } catch { return reply(500, "Sign-in code delivery is not configured."); }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return reply(413, "Payload too large.");
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return reply(413, "Payload too large.");

  const signed = verifyStandardWebhook({
    secret: env.SUPABASE_AUTH_HOOK_SECRET,
    id: request.headers.get("webhook-id"),
    timestamp: request.headers.get("webhook-timestamp"),
    signature: request.headers.get("webhook-signature"),
    body,
  });
  if (!signed) return reply(401, "Invalid signature.");

  let payload;
  try { payload = payloadSchema.safeParse(JSON.parse(body)); } catch { return reply(400, "Invalid payload."); }
  if (!payload.success) return reply(400, "Invalid payload.");

  // This app only signs people in. Other Auth emails (recovery, email change,
  // notifications) are not used, so they are acknowledged and not sent.
  if (!SIGN_IN_TYPES.has(payload.data.email_data.email_action_type)) return reply(200);

  try {
    await sendSignInCode(payload.data.user.email, payload.data.email_data.token, env);
    // An address the gym does not know gets nothing; the app's reply is the same either way.
    return reply(200);
  } catch {
    return reply(500, "Sign-in code could not be delivered.");
  }
}
