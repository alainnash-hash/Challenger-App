import "server-only";

import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { PHOTO_CACHE_SECONDS } from "./limits";
import { drainPhotoQueueQuietly } from "./purge";
import { downloadPhotoFile } from "./storage";

// Seeing a photo: /api/community/photo/<photo id>[?size=thumb]. Every request asks the database, with the member's
// own session, whether this member may see this photo (a linked member, a post that is not hidden, a photo that is
// live or their own): so a hidden photo is gone on the very next request. Anything else, including an unknown id,
// is the same 404. The file is then fetched with the server key and streamed; no Storage address is ever given out.
const id = z.uuid();
const notFound = () => privateAuthResponse(Response.json({ error: "not_found" }, { status: 404 }));

export async function servePhoto(request: Request, rawId: string): Promise<Response> {
  const photoId = id.safeParse(rawId);
  if (!photoId.success) return notFound();
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) return privateAuthResponse(Response.json({ error: "signed_out" }, { status: 401 }));

    // Generous: a feed shows a dozen or so photos at once.
    const limit = await takeRateLimit("member-photo-view", auth.user.id, 600, 60);
    if (limit !== "ok") return privateAuthResponse(Response.json({ error: limit === "limited" ? "limited" : "unavailable" }, { status: limit === "limited" ? 429 : 503 }));

    const { data, error } = await client.rpc("community_photo_access", { p_photo: photoId.data });
    if (error) return privateAuthResponse(Response.json({ error: "unavailable" }, { status: 503 }));
    const row = data?.[0];
    if (!row) return notFound();

    const thumb = new URL(request.url).searchParams.get("size") === "thumb";
    const bytes = await downloadPhotoFile(thumb ? row.thumb_path : row.path);
    if (!bytes) return notFound();
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": 'inline; filename="photo.jpg"',
        "X-Content-Type-Options": "nosniff",
        // Stable URL, so a phone keeps it; short, so a hidden photo does not linger on a phone for long.
        "Cache-Control": `private, max-age=${PHOTO_CACHE_SECONDS}`,
        Vary: "Cookie",
      },
    });
  } catch {
    return privateAuthResponse(Response.json({ error: "unavailable" }, { status: 503 }));
  }
}

// A member takes the photo off their own post (the post's words stay). 200 {result: "removed"}, 404 not_found.
export async function removeOwnPhoto(request: Request, rawId: string): Promise<Response> {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return privateAuthResponse(Response.json({ error: "forbidden" }, { status: 403 }));
  const photoId = id.safeParse(rawId);
  if (!photoId.success) return notFound();
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) return privateAuthResponse(Response.json({ error: "signed_out" }, { status: 401 }));
    const limit = await takeRateLimit("member-action", auth.user.id, 30, 60);
    if (limit !== "ok") return privateAuthResponse(Response.json({ error: limit === "limited" ? "limited" : "unavailable" }, { status: limit === "limited" ? 429 : 503 }));
    const { data, error } = await client.rpc("community_remove_photo", { p_photo: photoId.data });
    const result = data && typeof data === "object" && !Array.isArray(data) ? (data as { result?: unknown }).result : undefined;
    if (error || typeof result !== "string") return privateAuthResponse(Response.json({ error: "unavailable" }, { status: 503 }));
    if (result === "removed") {
      await drainPhotoQueueQuietly();
      return privateAuthResponse(Response.json({ result: "removed" }, { status: 200 }));
    }
    if (result === "not_found") return notFound();
    if (result === "not_linked") return privateAuthResponse(Response.json({ error: "not_linked" }, { status: 403 }));
    return privateAuthResponse(Response.json({ error: "unavailable" }, { status: 503 }));
  } catch {
    return privateAuthResponse(Response.json({ error: "unavailable" }, { status: 503 }));
  }
}
