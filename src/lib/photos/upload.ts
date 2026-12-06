import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { MAX_REQUEST_BYTES, MAX_UPLOAD_BYTES, photoPaths } from "./limits";
import { PhotoError, processPhoto } from "./process";
import { removePhotoFiles, uploadPhotoFiles } from "./storage";

// A member posts a photo with their words. Body: multipart/form-data with
//   photo (the file), body (1 to 500 characters), consent ("1": everyone in the photo is OK with it being shared),
//   alt (optional, up to 160 characters; defaults to the words), mission (optional mission id, as a text post).
// Order: same origin, signed in, size, rate limit, linked member, fields, the photo itself (re-encoded in memory,
// which strips its metadata), the two files into the private bucket, then ONE database function that checks
// everything again and creates the post and photo together; any failure after the upload deletes the files.
//   200 {result: "posted", id, photo: {id, src, thumbSrc, alt, state: "live" | "held"}, mission?}
//   400 {error, field?}: invalid | consent_required | unsupported_type (reason "heic") | too_many_pixels | corrupt | animated
//   401 signed_out   403 forbidden | not_linked | not_current   409 photo_limit   413 too_large
//   429 limited      503 unavailable
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const fieldsSchema = z.object({
  body: z.string().trim().min(1).max(500),
  alt: z.string().trim().min(1).max(160).optional(),
  mission: z.uuid().optional(),
});

export async function postCommunityPhoto(request: Request): Promise<Response> {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return json({ error: "forbidden" }, 403);

  let uploaded: { memberId: string; photoId: string } | null = null;
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return json({ error: "signed_out" }, 401);

    if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return json({ error: "too_large" }, 413);
    // Before any decoding: the image work costs CPU.
    const limit = await takeRateLimit("member-photo", data.user.id, 6, 60);
    if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503);

    const me = await client.rpc("current_member_id");
    if (me.error) return json({ error: "unavailable" }, 503);
    if (!me.data) return json({ error: "not_linked" }, 403);
    const memberId = me.data;

    let form: FormData;
    try { form = await request.formData(); } catch { return json({ error: "invalid", field: "body" }, 400); }
    const file = form.get("photo");
    if (!(file instanceof File) || file.size === 0) return json({ error: "invalid", field: "photo" }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return json({ error: "too_large" }, 413);
    const text = (name: string) => { const value = form.get(name); return typeof value === "string" && value !== "" ? value : undefined; };
    const fields = fieldsSchema.safeParse({ body: text("body"), alt: text("alt"), mission: text("mission") });
    if (!fields.success) return json({ error: "invalid", field: String(fields.error.issues[0]?.path[0] ?? "body") }, 400);
    if (text("consent") !== "1") return json({ error: "consent_required" }, 400);

    let processed;
    try {
      processed = await processPhoto(Buffer.from(await file.arrayBuffer()));
    } catch (failure) {
      if (failure instanceof PhotoError) {
        return json({ error: failure.code, ...(failure.reason ? { reason: failure.reason } : {}) }, failure.code === "too_large" ? 413 : 400);
      }
      throw failure;
    }

    const photoId = randomUUID();
    if (!(await uploadPhotoFiles(memberId, photoId, processed))) return json({ error: "unavailable" }, 503);
    uploaded = { memberId, photoId };

    const alt = fields.data.alt ?? fields.data.body.slice(0, 160);
    const { data: answer, error: failed } = await client.rpc("community_post_photo", {
      p_body: fields.data.body, p_mission: fields.data.mission as string, p_photo_id: photoId, p_alt: alt,
      p_width: processed.width, p_height: processed.height, p_bytes: processed.full.length, p_confirmed: true,
    });
    const reply = answer && typeof answer === "object" && !Array.isArray(answer) ? answer as { result?: unknown; id?: unknown; mission?: unknown; photo?: { state?: unknown } } : null;
    if (failed || !reply) { await discard(uploaded); return json({ error: "unavailable" }, 503); }

    if (reply.result === "posted" && typeof reply.id === "string") {
      uploaded = null;
      return json({
        result: "posted", id: reply.id,
        photo: { id: photoId, src: `/api/community/photo/${photoId}`, thumbSrc: `/api/community/photo/${photoId}?size=thumb`, alt, state: reply.photo?.state === "held" ? "held" : "live" },
        ...(typeof reply.mission === "string" ? { mission: reply.mission } : {}),
      }, 200);
    }
    await discard(uploaded);
    uploaded = null;
    switch (reply.result) {
      case "consent_required": return json({ error: "consent_required" }, 400);
      case "invalid": return json({ error: "invalid", field: "body" }, 400);
      case "limited": return json({ error: "limited" }, 429);
      case "photo_limit": return json({ error: "photo_limit" }, 409);
      case "not_linked": return json({ error: "not_linked" }, 403);
      case "not_current": return json({ error: "not_current" }, 403);
      default: return json({ error: "unavailable" }, 503);
    }
  } catch {
    if (uploaded) await discard(uploaded);
    return json({ error: "unavailable" }, 503);
  }
}

// Best effort: the daily orphan sweep deletes anything this misses.
async function discard({ memberId, photoId }: { memberId: string; photoId: string }) {
  try {
    const names = photoPaths(memberId, photoId);
    await removePhotoFiles([names.full, names.thumb]);
  } catch { /* swept later */ }
}
