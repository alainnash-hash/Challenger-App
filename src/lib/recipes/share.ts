import "server-only";

import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { recordSecurityEvent } from "@/lib/security/events";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// "I shared the recipe": a member who made a FUEL THE ASSET recipe and shared it online
// (tagging the gym) gets points once per recipe, on the honour system (migration
// 20261205230000; staff can take them back from the shares review list).
// Body {slug}. Order, as the other member actions: same origin, signed in, valid
// body, rate limit, then the one database function that checks and pays.
//   200 {result: "claimed" | "already", points}   points = what this call added (0 when already)
//   400 {error: "invalid"}        403 {error: "not_linked" | "not_current" | "forbidden"}
//   401 {error: "signed_out"}     429 {error: "limited"}     503 {error: "unavailable"}
const slugSchema = z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(64) }).strict();
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));

export async function claimRecipeShare(request: Request): Promise<Response> {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return json({ error: "forbidden" }, 403);

  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);

    let body: unknown;
    try { body = await readAuthJson(request); } catch { return json({ error: "invalid" }, 400); }
    const parsed = slugSchema.safeParse(body);
    if (!parsed.success) return json({ error: "invalid" }, 400);

    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit === "limited") recordSecurityEvent(request, "member_limited", { userId: data.user.id, detail: "member-action" });
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503);
    // Security Watch: refused claims (RW9) and the database's own per-member limit (RW12).
    const refused = (detail: string) => recordSecurityEvent(request, detail === "recipe-share" ? "member_limited" : "claim_refused", { userId: data.user.id, detail });

    const { data: answer, error: failed } = await client.rpc("claim_recipe_share", { p_slug: parsed.data.slug });
    if (failed || !answer || typeof answer !== "object" || Array.isArray(answer)) return json({ error: "unavailable" }, 503);
    const reply = answer as { result?: unknown; points?: unknown };
    switch (reply.result) {
      case "claimed":
      case "already":
        return json({ result: reply.result, points: Number.isSafeInteger(reply.points) ? reply.points : 0 }, 200);
      case "invalid": refused("invalid"); return json({ error: "invalid" }, 400);
      case "not_linked": refused("not_linked"); return json({ error: "not_linked" }, 403);
      case "not_current": refused("not_current"); return json({ error: "not_current" }, 403);
      case "limited": refused("recipe-share"); return json({ error: "limited" }, 429);
      default: return json({ error: "unavailable" }, 503);
    }
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
