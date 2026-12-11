import { postRecoveryLog } from "@/lib/recovery/member";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The member logs the recovery room for today (Home's tap or the QR poster). See src/lib/recovery/member.ts.
export async function POST(request: Request) {
  return postRecoveryLog(request);
}
