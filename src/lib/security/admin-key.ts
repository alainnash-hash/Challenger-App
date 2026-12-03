import { createHash, timingSafeEqual } from "node:crypto";

// Server-to-server calls from the staff dashboard carry
// "Authorization: Bearer <REWARDS_ADMIN_KEY>". Both values are hashed before the
// constant-time compare, so their lengths leak nothing. A key under 32
// characters is a setup mistake and never matches.
export function adminKeyMatches(authorization: string | null, key: string | undefined): boolean {
  if (!key || key.length < 32 || !authorization?.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(authorization.slice("Bearer ".length)).digest();
  const expected = createHash("sha256").update(key).digest();
  return timingSafeEqual(given, expected);
}
