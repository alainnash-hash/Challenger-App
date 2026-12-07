import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { MAX_REQUEST_BYTES, MAX_UPLOAD_BYTES, PHOTO_CACHE_SECONDS, profilePhotoPath } from "@/lib/photos/limits";
import { PhotoError, processAvatar } from "@/lib/photos/process";
import { drainPhotoQueueQuietly } from "@/lib/photos/purge";
import { downloadPhotoFile, removePhotoFiles, uploadProfilePhotoFile } from "@/lib/photos/storage";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// A member's profile photo (Jimmy's brief from Nash, 7 Dec), on the Community photo pipeline: the upload is
// re-encoded in memory (which strips its metadata) to one square 512 px JPEG in the private bucket, then ONE database
// function saves it as the member's photo; the old file is queued for deletion there. Nothing here logs the file.
//   POST   multipart "photo"  ->  200 {result:"saved", src} | 400 {error: invalid (field photo) | unsupported_type
//          (reason heic) | corrupt | animated | too_many_pixels} | 401 signed_out | 403 forbidden | not_linked
//          | 413 too_large | 429 limited | 503 unavailable
//   DELETE                    ->  200 {result:"removed" | "none"} | 401 | 403 | 429 | 503
//   GET    /<photo id>        ->  the JPEG for a linked member, else 404 (401 signed out)
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const photoIdSchema = z.uuid();

function sameOrigin(request: Request): boolean {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed */ }
  return Boolean(siteUrl) && isSameOriginPost(request.headers.get("origin"), siteUrl!);
}
const resultOf = (data: unknown) => data && typeof data === "object" && !Array.isArray(data) ? data as { result?: unknown } : null;

export async function postProfilePhoto(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  let stored: string | null = null;
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return json({ error: "too_large" }, 413);
    // Before any decoding: the image work costs CPU. Shares the Community photo budget.
    const limit = await takeRateLimit("member-photo", data.user.id, 6, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503);

    let form: FormData;
    try { form = await request.formData(); } catch { return json({ error: "invalid", field: "photo" }, 400); }
    const file = form.get("photo");
    if (!(file instanceof File) || file.size === 0) return json({ error: "invalid", field: "photo" }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return json({ error: "too_large" }, 413);

    let avatar: Buffer;
    try {
      avatar = await processAvatar(Buffer.from(await file.arrayBuffer()));
    } catch (failure) {
      if (failure instanceof PhotoError) {
        return json({ error: failure.code, ...(failure.reason ? { reason: failure.reason } : {}) }, failure.code === "too_large" ? 413 : 400);
      }
      throw failure;
    }

    const photoId = randomUUID();
    if (!(await uploadProfilePhotoFile(photoId, avatar))) return json({ error: "unavailable" }, 503);
    stored = photoId;
    const saved = await client.rpc("set_profile_photo", { p_photo_id: photoId, p_bytes: avatar.length });
    const reply = resultOf(saved.data);
    if (!saved.error && reply?.result === "saved") {
      stored = null;
      // The member's previous photo, if any, was queued by the database: delete it now (best effort).
      await drainPhotoQueueQuietly();
      return json({ result: "saved", src: `/api/profile/photo/${photoId}` }, 200);
    }
    await discard(photoId);
    stored = null;
    if (reply?.result === "not_linked") return json({ error: "not_linked" }, 403);
    return json({ error: "unavailable" }, 503);
  } catch {
    if (stored) await discard(stored);
    return json({ error: "unavailable" }, 503);
  }
}

// Best effort: the daily orphan sweep deletes anything this misses.
async function discard(photoId: string) {
  try { await removePhotoFiles([profilePhotoPath(photoId)]); } catch { /* swept later */ }
}

export async function removeProfilePhoto(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);
    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503);
    const removed = await client.rpc("remove_profile_photo");
    const result = resultOf(removed.data)?.result;
    if (removed.error || typeof result !== "string") return json({ error: "unavailable" }, 503);
    if (result === "not_linked") return json({ error: "not_linked" }, 403);
    if (result === "removed") await drainPhotoQueueQuietly();
    return json({ result: result === "removed" ? "removed" : "none" }, 200);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

const notFound = () => json({ error: "not_found" }, 404);
export async function serveProfilePhoto(request: Request, rawId: string): Promise<Response> {
  const photoId = photoIdSchema.safeParse(rawId);
  if (!photoId.success) return notFound();
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) return json({ error: "signed_out" }, 401);
    // Generous: a feed and a board show many faces at once (shares the Community photo budget).
    const limit = await takeRateLimit("member-photo-view", auth.user.id, 600, 60);
    if (limit !== "ok") return json({ error: limit === "limited" ? "limited" : "unavailable" }, limit === "limited" ? 429 : 503);
    const { data, error } = await client.rpc("profile_photo_access", { p_photo: photoId.data });
    if (error) return json({ error: "unavailable" }, 503);
    const row = data?.[0];
    if (!row) return notFound();
    const bytes = await downloadPhotoFile(row.path);
    if (!bytes) return notFound();
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": 'inline; filename="profile.jpg"',
        "X-Content-Type-Options": "nosniff",
        // A new photo has a new id, so a phone may keep this one; short, so a removed photo goes soon.
        "Cache-Control": `private, max-age=${PHOTO_CACHE_SECONDS}`,
        Vary: "Cookie",
      },
    });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
