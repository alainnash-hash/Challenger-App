import { postRecoveryUndo } from "@/lib/recovery/member";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The member's own undo of today's recovery room log. See src/lib/recovery/member.ts.
export async function POST(request: Request) {
  return postRecoveryUndo(request);
}
