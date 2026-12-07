import { getBenchmarks } from "@/lib/benchmarks/handlers";
import { benchmarksGate } from "@/lib/member/benchmarks-flag.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The signed-in member's own benchmarks (see src/lib/benchmarks/handlers.ts).
export async function GET(request: Request) {
  // Dark until BENCHMARKS says otherwise: 404 for anyone not allowed.
  const hidden = await benchmarksGate();
  if (hidden) return hidden;
  return getBenchmarks(request);
}
