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
});

export function parseServerEnv(source: unknown) {
  return parseEnvironment(serverEnvSchema, source);
}

export function getServerEnv() {
  return parseServerEnv(process.env);
}
