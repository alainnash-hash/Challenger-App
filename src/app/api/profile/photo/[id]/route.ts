import { serveProfilePhoto } from "@/lib/profile/photo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A member's profile photo, for linked members only. See src/lib/profile/photo.ts.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serveProfilePhoto(request, (await params).id);
}
