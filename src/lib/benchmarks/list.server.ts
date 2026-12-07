import "server-only";

import { benchmarkListSchema, type BenchmarkList } from "@/lib/domain/benchmarks";
import { createClient } from "@/lib/supabase/server";

export type BenchmarksLoad =
  | { kind: "signed_out" | "unlinked" | "unavailable" }
  | { kind: "linked"; data: BenchmarkList };

// The member's own benchmarks for a server-rendered page, through benchmark_list() with their own session
// (the function answers only their data). Same shape as GET /api/benchmarks. Never throws.
export async function loadBenchmarks(): Promise<BenchmarksLoad> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    if (authError || !auth?.claims?.sub) return { kind: "signed_out" };
    const { data, error } = await client.rpc("benchmark_list");
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return { kind: "unavailable" };
    const answer = data as { result?: unknown; exercises?: unknown; retest?: unknown };
    if (answer.result === "not_linked") return { kind: "unlinked" };
    if (answer.result !== "ok") return { kind: "unavailable" };
    const parsed = benchmarkListSchema.safeParse({ exercises: answer.exercises, retest: answer.retest });
    return parsed.success ? { kind: "linked", data: parsed.data } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
