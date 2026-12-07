import { markBadgeSeen } from "@/lib/badges/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The member has looked at a badge they earned (see src/lib/badges/handlers.ts).
export async function POST(request: Request) {
  return markBadgeSeen(request);
}
