import "server-only";

import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { isSingletSize, singletOutcomes } from "@/lib/domain/singlet";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// Giving (or changing) the Survivor singlet size: one database function,
// set_singlet_size, that checks the season, the size list and that the member
// has reached the target. Same order as the other member actions in ./actions:
// same origin, signed in, valid size, rate limit, then the function. A plain
// form gets a redirect back to Home; the app's own scripts ask for JSON.
const MAX_BYTES = 1024;
const known = new Set(singletOutcomes);

const reply = (wantsJson: boolean, outcome: string) => {
  const safe = known.has(outcome) ? outcome : "unavailable";
  return privateAuthResponse(wantsJson ? Response.json({ outcome: safe }) : new Response(null, {
    status: 303, headers: { Location: `/?survivor=${safe}` },
  }));
};

export async function setSingletSize(request: Request): Promise<Response> {
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");

  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) {
    return privateAuthResponse(Response.json({ error: "Use the app to do this." }, { status: 403 }));
  }

  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      return privateAuthResponse(wantsJson ? Response.json({ outcome: "signed_out" }, { status: 401 })
        : new Response(null, { status: 303, headers: { Location: "/join" } }));
    }

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return reply(wantsJson, "invalid");
    let size: unknown;
    try { size = (await request.formData()).get("size"); } catch { return reply(wantsJson, "invalid"); }
    if (!isSingletSize(size)) return reply(wantsJson, "invalid");

    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit !== "ok") return reply(wantsJson, limit === "limited" ? "limited" : "unavailable");

    const result = await client.rpc("set_singlet_size", { p_size: size });
    if (result.error || !result.data || typeof result.data !== "object") return reply(wantsJson, "unavailable");
    const outcome = (result.data as { result?: unknown }).result;
    return reply(wantsJson, typeof outcome === "string" ? outcome : "unavailable");
  } catch {
    return reply(wantsJson, "unavailable");
  }
}
