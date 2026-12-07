import { shareBenchmark } from "@/lib/benchmarks/handlers";
import { benchmarksGate } from "@/lib/member/benchmarks-flag.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Share a personal best to Community, on the member's tap (see src/lib/benchmarks/handlers.ts).
export async function POST(request: Request) {
  // Dark until BENCHMARKS says otherwise: 404 for anyone not allowed.
  const hidden = await benchmarksGate();
  if (hidden) return hidden;
  return shareBenchmark(request);
}
