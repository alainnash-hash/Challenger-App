import { removeOwnPhoto, servePhoto } from "@/lib/photos/serve";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// See a photo (GET, ?size=thumb for the small copy) or take your own off a post (DELETE).
// See src/lib/photos/serve.ts.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return servePhoto(request, (await params).id);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return removeOwnPhoto(request, (await params).id);
}
