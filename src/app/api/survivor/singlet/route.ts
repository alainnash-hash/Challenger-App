import { setSingletSize } from "@/lib/survivor/singlet-action";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The Survivor singlet size (see src/lib/survivor/singlet-action.ts). A fixed
// path, so it wins over /api/survivor/[action].
export async function POST(request: Request) {
  return setSingletSize(request);
}
