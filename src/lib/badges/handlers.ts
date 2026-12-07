import "server-only";

import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { seenBadgeSchema } from "@/lib/domain/badges";
import { isSameOriginPost } from "@/lib/domain/auth";
import { badgesGate } from "@/lib/member/badges-flag.server";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { readBadges } from "./list.server";

// Member Badges routes (migration 20261208060000). Every route is the signed-in member's own: a same-origin
// check on the write, the member's own session for the database (never the server key), the member rate limit,
// then one database function. Success is {result: ...}-style JSON, failure {error: ...} with the status.
//   GET  /api/badges        200 {best, newest, nextUp, badges: [11]}   (see composeBadges in domain/badges.ts)
//   POST /api/badges/seen   {badge}   200 {result: "seen"}   404 not_earned   400 invalid
//   401 signed_out   403 forbidden (another site) | not_linked   429 limited   503 unavailable
//
// PRIVACY: badges are never a security signal, so nothing here is written to the security events.
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const unavailable = () => json({ error: "unavailable" }, 503);

// GET /api/badges: the member's eleven badges, with what is next.
export async function getBadges(): Promise<Response> {
  try {
    // Dark until BADGES is on (or the member is on the test list): the route doesn't exist for anyone else.
    const hidden = await badgesGate();
    if (hidden) return hidden;
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);
    // A page loads it, so the allowance is generous (reads only; the one write is the seen mark below).
    const limit = await takeRateLimit("member-badges", data.user.id, 120, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : unavailable();
    const loaded = await readBadges(client);
    if (loaded.kind === "unlinked") return json({ error: "not_linked" }, 403);
    if (loaded.kind !== "linked") return unavailable();
    return json(loaded.data, 200);
  } catch {
    return unavailable();
  }
}

// POST /api/badges/seen {badge}: they have looked at it. Idempotent.
export async function markBadgeSeen(request: Request): Promise<Response> {
  try {
    const hidden = await badgesGate();
    if (hidden) return hidden;
    let siteUrl: string | undefined;
    try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
    if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return json({ error: "forbidden" }, 403);
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);
    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : unavailable();

    let body: unknown;
    try { body = await readAuthJson(request); } catch { return json({ error: "invalid" }, 400); }
    const parsed = seenBadgeSchema.safeParse(body);
    if (!parsed.success) return json({ error: "invalid", field: String(parsed.error.issues[0]?.path[0] ?? "body") }, 400);

    const result = await client.rpc("badge_mark_seen", { p_badge: parsed.data.badge });
    const answer = result.data as { result?: unknown } | null;
    if (result.error || !answer || typeof answer.result !== "string") return unavailable();
    switch (answer.result) {
      case "seen": return json({ result: "seen" }, 200);
      case "not_earned": return json({ error: "not_earned" }, 404);
      case "invalid": return json({ error: "invalid", field: "badge" }, 400);
      case "not_linked": return json({ error: "not_linked" }, 403);
      default: return unavailable();
    }
  } catch {
    return unavailable();
  }
}
