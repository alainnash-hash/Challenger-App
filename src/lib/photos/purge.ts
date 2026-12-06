import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { removePhotoFiles } from "./storage";

// Deleting photo files. A file is queued by a database trigger whenever its photo row goes (a post or member
// deleted, an unlink, staff, the 7-day purge); this drains the queue. Called straight after a delete (best
// effort) and by the daily cron, which is the backstop. A file that fails 10 times stops being offered.
const BATCH = 100;

export async function drainPhotoQueue(maxBatches = 5): Promise<{ deleted: number; failed: number }> {
  const admin = createAdminClient();
  let deleted = 0;
  let failed = 0;
  for (let round = 0; round < maxBatches; round += 1) {
    const { data, error } = await admin.rpc("photo_purge_pending", { p_limit: BATCH });
    if (error) throw error;
    const paths = (data ?? []).map((row) => row.path);
    if (paths.length === 0) break;
    const ok = await removePhotoFiles(paths);
    const marked = await admin.rpc("photo_purge_mark", { p_paths: paths, p_ok: ok, p_error: ok ? undefined : "storage remove failed" });
    if (marked.error) throw marked.error;
    if (ok) deleted += paths.length; else { failed += paths.length; break; }
  }
  return { deleted, failed };
}

// Never throws: used right after a member's or staff's action, which has already succeeded.
export async function drainPhotoQueueQuietly(): Promise<void> {
  try { await drainPhotoQueue(1); } catch { /* the daily cron picks it up */ }
}

// The daily run: files of posts hidden for 7 days (Nash's answer), then the queue, then files no row points at.
export async function runPhotoPurge(): Promise<{ hiddenPurged: number; deleted: number; failed: number; orphansDeleted: number }> {
  const admin = createAdminClient();
  const hidden = await admin.rpc("photo_purge_hidden", { p_days: 7 });
  if (hidden.error) throw hidden.error;
  const { deleted, failed } = await drainPhotoQueue(20);
  let orphansDeleted = 0;
  const orphans = await admin.rpc("photo_orphans", { p_grace_minutes: 60 });
  if (orphans.error) throw orphans.error;
  const names = (orphans.data ?? []).map((row) => row.name);
  for (let at = 0; at < names.length; at += BATCH) {
    const batch = names.slice(at, at + BATCH);
    if (await removePhotoFiles(batch)) orphansDeleted += batch.length;
  }
  return { hiddenPurged: hidden.data ?? 0, deleted, failed, orphansDeleted };
}
