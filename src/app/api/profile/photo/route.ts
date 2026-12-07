import { postProfilePhoto, removeProfilePhoto } from "@/lib/profile/photo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Re-encoding a photo takes a moment.
export const maxDuration = 30;

// The member's own profile photo: set it (POST) or take it off (DELETE). See src/lib/profile/photo.ts.
export async function POST(request: Request) {
  return postProfilePhoto(request);
}

export async function DELETE(request: Request) {
  return removeProfilePhoto(request);
}
