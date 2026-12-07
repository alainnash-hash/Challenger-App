import { postDisplayName } from "@/lib/profile/name";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The member's display name. See src/lib/profile/name.ts.
export async function POST(request: Request) {
  return postDisplayName(request);
}
