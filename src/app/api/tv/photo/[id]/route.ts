import { z } from "zod";
import { downloadPhotoFile } from "@/lib/photos/storage";
import { tvKeyOk, tvStore } from "@/lib/tv/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A face on the gym wall TV: only for a member the TV may show (opted in to the board and competing).
//   GET /<photo id> (x-tv-key)  ->  the JPEG | 404
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!tvKeyOk(request)) return notFound();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return notFound();
  try {
    const path = await tvStore().photoPath(id.data);
    const bytes = path ? await downloadPhotoFile(path) : null;
    if (!bytes) return notFound();
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        // A new photo has a new id; short, so a removed photo or a member who leaves the board goes soon.
        "Cache-Control": "private, max-age=600",
      },
    });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
