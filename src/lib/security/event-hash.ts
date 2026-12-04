import { createHmac } from "node:crypto";

// Security Watch (design v2, Nash 4 Dec: "Country + scrambled code"). Addresses,
// emails and user ids become a short keyed hash before anything is stored or
// sent, with REWARDS_SECURITY_HASH_KEY: its own key, never the Supabase secret
// key. The raw value is never kept. Plain module (no server-only, no "@/" paths)
// so `npm run security:hash-ip` prints exactly what the writers store.

export const HASH_CHARS = 12;
const MIN_KEY = 32;

type SecretNames = {
  REWARDS_SECURITY_HASH_KEY?: string; SUPABASE_SECRET_KEY?: string; REWARDS_ADMIN_KEY?: string;
  REWARDS_SECURITY_KEY?: string; CRON_SECRET?: string; AHP_SYNC_WEBHOOK_SECRET?: string;
};
/**
 * The hash key, or undefined when it is missing, under 32 characters, or the same
 * value as any other secret (Jimmy's review L1): a reused secret would let anyone
 * who holds that other secret reverse the hashes of known addresses.
 */
export function hashKeyFrom(env: SecretNames): string | undefined {
  const key = env.REWARDS_SECURITY_HASH_KEY;
  if (!key || key.length < MIN_KEY) return undefined;
  const others = [env.SUPABASE_SECRET_KEY, env.REWARDS_ADMIN_KEY, env.REWARDS_SECURITY_KEY, env.CRON_SECRET, env.AHP_SYNC_WEBHOOK_SECRET];
  return others.includes(key) ? undefined : key;
}

/** The keyed hash (12 hex characters), or null when the key is missing or too short. */
export function securityHash(key: string | undefined, value: string): string | null {
  if (!key || key.length < MIN_KEY) return null;
  return createHmac("sha256", key).update(value).digest("hex").slice(0, HASH_CHARS);
}

/** The caller's address as Vercel gives it (same rule as rate-limit.ts clientAddress). */
export function addressOf(headers: Headers): string | null {
  return headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** Two-letter country from Vercel's header, else null. */
export function countryOf(headers: Headers): string | null {
  const value = headers.get("x-vercel-ip-country")?.trim().toUpperCase();
  return value && /^[A-Z]{2}$/.test(value) ? value : null;
}

// Prefixes so a hashed email can never be mistaken for a hashed user id.
export const emailSubject = (key: string | undefined, email: string) => {
  const hash = securityHash(key, `email:${email.trim().toLowerCase()}`);
  return hash ? `e:${hash}` : null;
};
export const userSubject = (key: string | undefined, userId: string) => {
  const hash = securityHash(key, `user:${userId}`);
  return hash ? `u:${hash}` : null;
};
