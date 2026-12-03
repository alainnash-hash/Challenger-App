import { createHmac, timingSafeEqual } from "node:crypto";

// Standard Webhooks verification (https://www.standardwebhooks.com), as used by
// Supabase Auth hooks. The secret looks like "v1,whsec_<base64>"; the signed
// content is "<webhook-id>.<webhook-timestamp>.<raw body>" with HMAC-SHA256, and
// webhook-signature holds one or more space-separated "v1,<base64>" values.
// The 5-minute window is our choice; the spec leaves the tolerance open.
export function verifyStandardWebhook({ secret, id, timestamp, signature, body, now = Date.now(), toleranceSeconds = 300 }: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: number;
  toleranceSeconds?: number;
}): boolean {
  if (!secret.startsWith("v1,whsec_") || !id || id.length > 256 || !timestamp || !signature) return false;
  const key = Buffer.from(secret.slice("v1,whsec_".length), "base64");
  if (key.length === 0) return false;
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) return false;

  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((entry) => {
    if (!entry.startsWith("v1,")) return false;
    const given = Buffer.from(entry.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
