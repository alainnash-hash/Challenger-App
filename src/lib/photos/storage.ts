import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { PHOTO_BUCKET, photoPaths, profilePhotoPath } from "./limits";

// The ONLY module that talks to the photo bucket (a test fails if another file calls upload, download or
// remove on it). It uses the server key; members never get a Storage URL or any Storage access.
export async function uploadPhotoFiles(memberId: string, photoId: string, files: { full: Buffer; thumb: Buffer }): Promise<boolean> {
  const bucket = createAdminClient().storage.from(PHOTO_BUCKET);
  const names = photoPaths(memberId, photoId);
  const options = { contentType: "image/jpeg", upsert: false, cacheControl: "3600" };
  const first = await bucket.upload(names.full, files.full, options);
  if (first.error) return false;
  const second = await bucket.upload(names.thumb, files.thumb, options);
  if (second.error) {
    await bucket.remove([names.full]);
    return false;
  }
  return true;
}

// A profile photo: one file, never overwritten in place (a new photo gets a new id; the old file is queued).
export async function uploadProfilePhotoFile(photoId: string, data: Buffer): Promise<boolean> {
  const { error } = await createAdminClient().storage.from(PHOTO_BUCKET)
    .upload(profilePhotoPath(photoId), data, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
  return !error;
}

export async function downloadPhotoFile(path: string): Promise<ArrayBuffer | null> {
  const { data, error } = await createAdminClient().storage.from(PHOTO_BUCKET).download(path);
  if (error || !data) return null;
  return data.arrayBuffer();
}

// Deleting something that is already gone is not an error.
export async function removePhotoFiles(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  const { error } = await createAdminClient().storage.from(PHOTO_BUCKET).remove(paths);
  return !error;
}
