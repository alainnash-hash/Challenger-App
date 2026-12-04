// Prints the short keyed hash Security Watch stores for one address, using
// REWARDS_SECURITY_HASH_KEY from .env.local, so the gym's address can be set on
// the dashboard (REWARDS_GYM_IP_HASHES) without the address itself being stored
// anywhere. Prints the hash and nothing else; writes nothing.
//
//   npm run security:hash-ip -- <address>
import { pathToFileURL } from "node:url";
import { hashKeyFrom, securityHash } from "../src/lib/security/event-hash.ts";

/** → { out, code }: the line to print, and the exit code. env: the environment (the same key rule as the writers). */
export function hashIp(address, env) {
  const value = String(address ?? "").trim();
  if (!value) return { out: "Usage: npm run security:hash-ip -- <address>", code: 1 };
  const hash = securityHash(hashKeyFrom(env ?? {}), value);
  if (!hash) return { out: "REWARDS_SECURITY_HASH_KEY is not set in .env.local, is under 32 characters, or is the same as another secret.", code: 1 };
  return { out: hash, code: 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { out, code } = hashIp(process.argv[2], process.env);
  console.log(out);
  process.exitCode = code;
}
