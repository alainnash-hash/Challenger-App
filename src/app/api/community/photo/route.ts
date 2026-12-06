import { postCommunityPhoto } from "@/lib/photos/upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Re-encoding a photo takes a moment.
export const maxDuration = 30;

// A member posts a photo (see src/lib/photos/upload.ts).
export async function POST(request: Request) {
  return postCommunityPhoto(request);
}
