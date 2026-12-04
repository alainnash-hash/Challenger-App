import { claimRecipeShare } from "@/lib/recipes/share";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A member says they shared a FUEL THE ASSET recipe (see src/lib/recipes/share.ts).
export async function POST(request: Request) {
  return claimRecipeShare(request);
}
