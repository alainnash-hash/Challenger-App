import { getBenchmarks } from "@/lib/benchmarks/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The signed-in member's own benchmarks (see src/lib/benchmarks/handlers.ts).
export async function GET(request: Request) {
  return getBenchmarks(request);
}
