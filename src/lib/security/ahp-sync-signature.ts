import { createHmac, timingSafeEqual } from "node:crypto";

// Check-ins from ahp-sync are signed with the scheme ahp-sync already uses for
// its security report: x-ahp-time is unix seconds and x-ahp-signature is the hex
// HMAC-SHA256 of "<time>.<raw body>" under AHP_SYNC_WEBHOOK_SECRET. A signature
// more than five minutes from now is refused, so a captured request can't be
// replayed later (repeats inside the window are deduplicated by event_id).
export function verifyAhpSyncSignature({ secret, time, signature, body, now = Date.now(), toleranceSeconds = 300 }: {
  secret: string;
  time: string | null;
  signature: string | null;
  body: string;
  now?: number;
  toleranceSeconds?: number;
}): boolean {
  // Real secrets are 64 hex characters; anything under 16 is a setup mistake.
  if (secret.length < 16 || !time || !signature) return false;
  if (!/^\d{1,12}$/.test(time) || Math.abs(now / 1000 - Number(time)) > toleranceSeconds) return false;
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${time}.${body}`).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}
