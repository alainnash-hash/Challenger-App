import "server-only";

import { createHmac } from "node:crypto";
import { getServerEnv } from "@/lib/env.server";
import { createAdminClient } from "@/lib/supabase/admin";

export type RateLimitResult = "ok" | "limited" | "unavailable";

// Vercel sets these itself and overwrites anything the visitor sends. Without a
// platform address every caller shares one bucket, which errs on the strict side.
export function clientAddress(request: Request): string {
  return request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}

// Counts one attempt in a shared database window, so the limit holds across
// server instances. The subject (an address or email) is stored only as a keyed
// hash. Any failure reports "unavailable": callers must refuse, never allow.
export async function takeRateLimit(scope: string, subject: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  try {
    const digest = createHmac("sha256", getServerEnv().SUPABASE_SECRET_KEY).update(subject).digest("hex");
    const { data, error } = await createAdminClient().rpc("take_rate_limit", {
      p_key: `${scope}:${digest}`, p_limit: limit, p_window_seconds: windowSeconds,
    });
    if (error || typeof data !== "boolean") return "unavailable";
    return data ? "ok" : "limited";
  } catch {
    return "unavailable";
  }
}
