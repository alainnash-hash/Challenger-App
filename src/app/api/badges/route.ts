import { getBadges } from "@/lib/badges/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The signed-in member's own badges (see src/lib/badges/handlers.ts).
export async function GET() {
  return getBadges();
}
