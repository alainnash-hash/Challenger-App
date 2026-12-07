import { recordBenchmark } from "@/lib/benchmarks/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Record a benchmark (see src/lib/benchmarks/handlers.ts).
export async function POST(request: Request) {
  return recordBenchmark(request);
}
