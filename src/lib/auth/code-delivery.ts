import "server-only";

import { z } from "zod";
import { parseEnvironment } from "@/lib/env";

// Sign-in codes are delivered by GoHighLevel, which already emails members from
// the gym's sending domain (Nash's decision, 2026-12-03). Shapes follow GHL's
// published API v2 pages for "Get Duplicate Contact" and "Send a new message";
// both pages require the header "Version: v3".
const GHL_API = "https://services.leadconnectorhq.com";
const GHL_VERSION = "v3";
// Supabase gives an HTTP hook 5 seconds in total, so each call gets 2.
const CALL_TIMEOUT_MS = 2000;

const text = z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1));
const deliveryEnvSchema = z.object({
  GHL_API_KEY: text,
  GHL_LOCATION_ID: text,
  SUPABASE_AUTH_HOOK_SECRET: text.pipe(z.string().startsWith("v1,whsec_")),
});

export function getCodeDeliveryEnv(source: unknown = process.env) {
  return parseEnvironment(deliveryEnvSchema, source);
}

// Just the two GHL values, for checking an email before asking Auth for a code (the sign-in route) and for the
// Sign-ups list. null when either is missing, so those checks are skipped and sign-in works as before.
const lookupEnvSchema = z.object({ GHL_API_KEY: text, GHL_LOCATION_ID: text });
export type ContactLookupEnv = z.infer<typeof lookupEnvSchema>;
export function getContactLookupEnv(source: unknown = process.env): ContactLookupEnv | null {
  const parsed = lookupEnvSchema.safeParse(source);
  return parsed.success ? { GHL_API_KEY: parsed.data.GHL_API_KEY, GHL_LOCATION_ID: parsed.data.GHL_LOCATION_ID } : null;
}

export type DeliveryResult = "sent" | "unknown-contact";

const contactSchema = z.object({ contact: z.object({ id: z.string().min(1) }).passthrough().nullable().optional() }).passthrough();
const sentSchema = z.object({ messageId: z.string().min(1) }).passthrough();

const ghlHeaders = (env: ContactLookupEnv) => ({ Authorization: `Bearer ${env.GHL_API_KEY}`, Version: GHL_VERSION, Accept: "application/json" });

// The GHL contact id for an email, or null when the gym has no contact with it. Throws on any failure, never
// with the address in the error.
async function findContact(email: string, env: ContactLookupEnv, send: typeof fetch): Promise<string | null> {
  const lookup = new URL("/contacts/search/duplicate", GHL_API);
  lookup.searchParams.set("locationId", env.GHL_LOCATION_ID);
  lookup.searchParams.set("email", email);
  const found = await send(lookup, { headers: ghlHeaders(env), signal: AbortSignal.timeout(CALL_TIMEOUT_MS), cache: "no-store" });
  if (!found.ok) throw new Error(`Contact lookup failed with HTTP ${found.status}.`);
  const contact = contactSchema.safeParse(await found.json());
  if (!contact.success) throw new Error("Contact lookup returned an unexpected shape.");
  return contact.data.contact?.id ?? null;
}

// Whether a sign-in code to this email would be sent at all (the gym has it as a GHL contact).
export async function emailOnFile(email: string, env: ContactLookupEnv, send: typeof fetch = fetch): Promise<boolean> {
  return (await findContact(email, env, send)) !== null;
}

// Emails a code only to someone the gym already has as a GHL contact. Unknown
// addresses get nothing, and no contact is created. Throws on any failure; no
// error ever contains the address or the code.
export async function sendSignInCode(email: string, code: string, env = getCodeDeliveryEnv(), send = fetch): Promise<DeliveryResult> {
  if (!/^\d{6,8}$/.test(code)) throw new Error("Expected a 6 to 8 digit code.");
  const headers = ghlHeaders(env);
  const contactId = await findContact(email, env, send);
  if (!contactId) return "unknown-contact";

  const message = await send(new URL("/conversations/messages", GHL_API), {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    cache: "no-store",
    body: JSON.stringify({
      type: "Email",
      contactId,
      // Required by the schema; "delivered" is the value in GHL's own example.
      status: "delivered",
      emailTo: email,
      subject: `${code} is your AHP Rewards code`,
      message: `Your AHP Rewards sign-in code is ${code}. It expires soon. If you didn't ask for it, you can ignore this email.`,
      html: signInEmailHtml(code),
    }),
  });
  if (!message.ok) throw new Error(`Message send failed with HTTP ${message.status}.`);
  if (!sentSchema.safeParse(await message.json()).success) throw new Error("Message send returned an unexpected shape.");
  return "sent";
}

// The code is 6 to 8 digits (checked above), so nothing here needs escaping.
function signInEmailHtml(code: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#0E0F12;max-width:420px">
<p style="font-size:16px;margin:0 0 16px">Your AHP Rewards sign-in code:</p>
<p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:0 0 16px">${code}</p>
<p style="font-size:14px;color:#55606E;margin:0">Type it into the app to sign in. It expires soon. If you didn't ask for it, you can ignore this email.</p>
</div>`;
}
