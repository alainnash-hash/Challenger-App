import { addBenchmarkExercise } from "@/lib/benchmarks/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Add an exercise of the member's own (see src/lib/benchmarks/handlers.ts).
export async function POST(request: Request) {
  return addBenchmarkExercise(request);
}
