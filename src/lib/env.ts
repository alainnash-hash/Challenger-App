import { z } from "zod";

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ protocol: /^https?$/ }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().trim().min(1),
});

export function parseEnvironment<Schema extends z.ZodType>(
  schema: Schema,
  source: unknown,
): z.output<Schema> {
  const result = schema.safeParse(source);

  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path[0]))];
    // Zod's full error may contain input values. Report variable names only.
    throw new Error(`Invalid or missing environment variables: ${names.join(", ")}`);
  }

  return result.data;
}

export function getPublicEnv() {
  // Next.js only inlines public variables accessed through literal property names.
  return parseEnvironment(publicEnvSchema, {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}
