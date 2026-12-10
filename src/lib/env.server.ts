import "server-only";

import { z } from "zod";
import { parseEnvironment, publicEnvSchema } from "./env";

const optionalText = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SECRET_KEY: z.string().trim().min(1),
  AHP_SYNC_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  AHP_SYNC_API_KEY: optionalText,
  AHP_SYNC_WEBHOOK_SECRET: optionalText,
  REWARDS_ADMIN_KEY: optionalText,
  CRON_SECRET: optionalText,
  // Security Watch (design v2, 4 Dec): the dashboard's read-only key for
  // /api/admin/security/*, separate from the admin key that can write; and the
  // key that turns addresses, emails and user ids into short hashes.
  REWARDS_SECURITY_KEY: optionalText,
  REWARDS_SECURITY_HASH_KEY: optionalText,
  // Self-linking stays off unless this is exactly "true". Turned off on
  // 2026-12-03 after the security review found a sign-in email could be changed
  // to someone else's before linking; back on once that is fixed and reviewed.
  REWARDS_SELF_LINK_ENABLED: optionalText,
  // Benchmarks ships dark (7 Dec): "on" for everyone, "test" for the member numbers in BENCHMARKS_TEST_MEMBERS
  // (comma separated), anything else (or unset) off. See domain/benchmark-flag.
  BENCHMARKS: optionalText,
  BENCHMARKS_TEST_MEMBERS: optionalText,
  // Badges ships dark (7 Dec): "on" for everyone, "test" for the member numbers in BADGES_TEST_MEMBERS (comma
  // separated), anything else (or unset) off. See domain/feature-flag.
  BADGES: optionalText,
  BADGES_TEST_MEMBERS: optionalText,
  // The gym wall TV's display key (10 Dec): the long random secret after the # in the TV's /tv address. Unset: no TV.
  TV_DISPLAY_KEY: optionalText,
});

export function selfLinkEnabled(env: { REWARDS_SELF_LINK_ENABLED?: string }) {
  return env.REWARDS_SELF_LINK_ENABLED === "true";
}

export function parseServerEnv(source: unknown) {
  return parseEnvironment(serverEnvSchema, source);
}

export function getServerEnv() {
  return parseServerEnv(process.env);
}
