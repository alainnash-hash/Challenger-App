import "server-only";

import { benchmarksMode, benchmarksVisible, testMembers } from "@/lib/domain/benchmark-flag";
import { getServerEnv } from "@/lib/env.server";
import { createClient } from "@/lib/supabase/server";

// Is Benchmarks switched on for the signed-in member? See domain/benchmark-flag for the three settings.
// Only "test" has to ask who they are (their own members row, through their own session), so "off" and "on"
// cost nothing. Anything that goes wrong means hidden.
export async function benchmarksEnabled(): Promise<boolean> {
  try {
    const env = getServerEnv();
    const mode = benchmarksMode(env.BENCHMARKS);
    if (mode !== "test") return mode === "on";
    const client = await createClient();
    const { data: auth, error } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (error || !userId) return false;
    const { data } = await client.from("members").select("clubfit_member_id").eq("auth_user_id", userId).maybeSingle();
    return benchmarksVisible(mode, data?.clubfit_member_id, testMembers(env.BENCHMARKS_TEST_MEMBERS));
  } catch {
    return false;
  }
}

// For the top of every /api/benchmarks route: while Benchmarks is dark for this member the route doesn't exist.
//   const hidden = await benchmarksGate(); if (hidden) return hidden;
export async function benchmarksGate(): Promise<Response | null> {
  if (await benchmarksEnabled()) return null;
  return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
