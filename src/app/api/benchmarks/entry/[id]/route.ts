import { deleteBenchmarkEntry } from "@/lib/benchmarks/handlers";
import { benchmarksGate } from "@/lib/member/benchmarks-flag.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Delete one of the member's own entries (see src/lib/benchmarks/handlers.ts).
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Dark until BENCHMARKS says otherwise: 404 for anyone not allowed.
  const hidden = await benchmarksGate();
  if (hidden) return hidden;
  return deleteBenchmarkEntry(request, (await params).id);
}
