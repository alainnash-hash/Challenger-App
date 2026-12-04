import { z } from "zod";
import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { downloadPhotoFile } from "@/lib/photos/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A photo's picture, for staff moderating (key-only, like every admin route): any photo, whatever its state, hidden
// and waiting ones included. The dashboard's server relays the bytes to the staff screen; the admin key never
// reaches a browser. 404 for an unknown id.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return reply({ error: "not_found" }, 404);
  try {
    const path = await adminStore().photoPath(id.data);
    const bytes = path ? await downloadPhotoFile(path) : null;
    if (!bytes) return reply({ error: "not_found" }, 404);
    return new Response(bytes, { status: 200, headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
