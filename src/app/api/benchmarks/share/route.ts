import { shareBenchmark } from "@/lib/benchmarks/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Share a personal best to Community, on the member's tap (see src/lib/benchmarks/handlers.ts).
export async function POST(request: Request) {
  return shareBenchmark(request);
}
