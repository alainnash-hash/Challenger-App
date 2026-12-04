import { runMemberAction } from "@/lib/survivor/actions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Community actions (see src/lib/survivor/actions.ts).
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  return runMemberAction(request, "community", (await params).action);
}
