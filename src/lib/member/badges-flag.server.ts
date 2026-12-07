import "server-only";

import { featureMode, featureVisible, testMembers } from "@/lib/domain/feature-flag";
import { getServerEnv } from "@/lib/env.server";
import { createClient } from "@/lib/supabase/server";

// Are Badges switched on for the signed-in member? Env BADGES: "on" for everyone, "test" for the member numbers
// in BADGES_TEST_MEMBERS, anything else off (domain/feature-flag). Only "test" has to ask who they are (their own
// members row, through their own session); "off" and "on" cost nothing. Anything that goes wrong means hidden.
export async function badgesEnabled(): Promise<boolean> {
  try {
    const env = getServerEnv();
    const mode = featureMode(env.BADGES);
    if (mode !== "test") return mode === "on";
    const client = await createClient();
    const { data: auth, error } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (error || !userId) return false;
    const { data } = await client.from("members").select("clubfit_member_id").eq("auth_user_id", userId).maybeSingle();
    return featureVisible(mode, data?.clubfit_member_id, testMembers(env.BADGES_TEST_MEMBERS));
  } catch {
    return false;
  }
}

// For the top of the badge routes and the feed's badge mapping: while Badges is dark for the caller the route
// doesn't exist.   const hidden = await badgesGate(); if (hidden) return hidden;
export async function badgesGate(): Promise<Response | null> {
  if (await badgesEnabled()) return null;
  return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
