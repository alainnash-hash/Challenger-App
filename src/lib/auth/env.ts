import "server-only";

import { z } from "zod";
import { authSiteSchema } from "@/lib/domain/auth";
import { parseEnvironment } from "@/lib/env";

const blankToUndefined = (value: unknown) => value === "" ? undefined : value;
const authEnvSchema = z.object({
  AUTH_EMAIL_ENABLED: z.preprocess(blankToUndefined, z.enum(["true", "false"]).default("false")),
  AUTH_SITE_URL: z.preprocess(blankToUndefined, authSiteSchema.optional()),
}).superRefine((env, context) => {
  if (env.AUTH_EMAIL_ENABLED === "true" && !env.AUTH_SITE_URL) {
    context.addIssue({ code: "custom", path: ["AUTH_SITE_URL"], message: "A site origin is required." });
  }
});

export function getAuthEnv(source: unknown = process.env) {
  const env = parseEnvironment(authEnvSchema, source);
  return { emailEnabled: env.AUTH_EMAIL_ENABLED === "true", siteUrl: env.AUTH_SITE_URL };
}
