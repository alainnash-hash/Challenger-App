import { deleteBenchmarkEntry } from "@/lib/benchmarks/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Delete one of the member's own entries (see src/lib/benchmarks/handlers.ts).
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return deleteBenchmarkEntry(request, (await params).id);
}
