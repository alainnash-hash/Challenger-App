import "server-only";

import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// A member's display name (Jimmy's brief from Nash, 7 Dec: free text, 24 at most, shown on the boards and Community).
// The rule itself (tidy, 2 to 24, a letter or digit, no blocked word) lives in the database, set_display_name(), so
// nothing can skip it; this only checks the shape and passes the database's answer on.
//   POST {name}  ->  200 {result:"saved", name (what now shows)} | 400 {error:"invalid", reason?: too_short | too_long
//                    | no_letters | blocked} | 401 signed_out | 403 forbidden | not_linked | 429 limited | 503 unavailable
// An empty name clears it: the member shows as their first name again.
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const bodySchema = z.object({ name: z.string().max(100) }).strict();

export async function postDisplayName(request: Request): Promise<Response> {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return json({ error: "forbidden" }, 403);
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);
    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503);

    let raw: unknown;
    try { raw = await request.json(); } catch { return json({ error: "invalid" }, 400); }
    const input = bodySchema.safeParse(raw);
    if (!input.success) return json({ error: "invalid" }, 400);

    const saved = await client.rpc("set_display_name", { p_name: input.data.name });
    const reply = saved.data && typeof saved.data === "object" && !Array.isArray(saved.data)
      ? saved.data as { result?: unknown; name?: unknown; reason?: unknown } : null;
    if (saved.error || !reply) return json({ error: "unavailable" }, 503);
    if (reply.result === "saved" && typeof reply.name === "string") return json({ result: "saved", name: reply.name }, 200);
    if (reply.result === "invalid") {
      const reason = typeof reply.reason === "string" && /^[a-z_]{1,20}$/.test(reply.reason) ? reply.reason : undefined;
      return json({ error: "invalid", ...(reason ? { reason } : {}) }, 400);
    }
    if (reply.result === "not_linked") return json({ error: "not_linked" }, 403);
    return json({ error: "unavailable" }, 503);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
