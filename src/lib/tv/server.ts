import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerEnv } from "@/lib/env.server";

// The TV's own key (TV_DISPLAY_KEY), sent by the TV page in the x-tv-key header. The page keeps it after the # in
// its address, which a browser never sends, so the key stays out of every request log. Unset or short: no TV.
export function tvKeyMatches(given: string | null | undefined, expected: string | undefined): boolean {
  if (!expected || expected.length < 32 || !given) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

export function tvKeyOk(request: Request): boolean {
  let expected: string | undefined;
  try { expected = getServerEnv().TV_DISPLAY_KEY; } catch { expected = undefined; }
  return tvKeyMatches(request.headers.get("x-tv-key"), expected);
}

// An announcement as staff write it. image: a picture the app serves from /tv/ (a QR code, say).
const text = (max: number) => z.string().trim().min(1).max(max);
const actor = z.object({ staffId: z.uuid(), name: z.string().trim().min(1).max(80) }).strict();
const announcementFields = {
  title: text(60),
  body: z.string().trim().max(240).default(""),
  dateLine: text(40).nullable().default(null),
  image: z.string().regex(/^\/tv\/[a-z0-9-]{1,60}\.(png|jpg|webp)$/).nullable().default(null),
  imageLabel: text(40).nullable().default(null),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  sortOrder: z.number().int().min(0).max(999).default(0),
};
// POST: a new one (no id) or a change to one (its id, every field again). DELETE: {id}.
export const tvAnnouncementSaveSchema = z.object({ id: z.uuid().optional(), ...announcementFields, actor, requestId: z.uuid() }).strict()
  .refine((a) => Date.parse(a.endsAt) > Date.parse(a.startsAt), { path: ["endsAt"], message: "ends before it starts" });
export const tvAnnouncementDeleteSchema = z.object({ id: z.uuid(), actor, requestId: z.uuid() }).strict();
export type TvAnnouncement = Omit<z.infer<typeof tvAnnouncementSaveSchema>, "id" | "actor" | "requestId">;

const columns = "id, title, body, date_line, image, image_label, starts_at, ends_at, sort_order, updated_at";
type Row = { id: string; title: string; body: string; date_line: string | null; image: string | null; image_label: string | null; starts_at: string; ends_at: string; sort_order: number; updated_at: string };
export const announcementOut = (r: Row) => ({ id: r.id, title: r.title, body: r.body, dateLine: r.date_line, image: r.image, imageLabel: r.image_label,
  startsAt: r.starts_at, endsAt: r.ends_at, sortOrder: r.sort_order, updatedAt: r.updated_at });
const row = (a: TvAnnouncement) => ({ title: a.title, body: a.body, date_line: a.dateLine, image: a.image, image_label: a.imageLabel,
  starts_at: a.startsAt, ends_at: a.endsAt, sort_order: a.sortOrder, updated_at: new Date().toISOString() });

export function tvStore(admin = createAdminClient()) {
  return {
    async timeZone() {
      const { data } = await admin.from("settings").select("timezone").single();
      return data?.timezone ?? "Australia/Melbourne";
    },
    async snapshot(today: string, now: string): Promise<unknown> {
      const { data, error } = await admin.rpc("tv_snapshot", { p_today: today, p_now: now });
      if (error) throw error;
      return data;
    },
    async photoPath(photoId: string): Promise<string | null> {
      const { data, error } = await admin.rpc("tv_photo_path", { p_photo: photoId });
      if (error) throw error;
      return data ?? null;
    },
    // Recent and coming ones (ended in the last 30 days or later), newest start first.
    async listAnnouncements() {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data, error } = await admin.from("tv_announcements").select(columns).gte("ends_at", since).order("starts_at", { ascending: false }).limit(100);
      if (error) throw error;
      return (data as Row[]).map(announcementOut);
    },
    async saveAnnouncement(id: string | null, a: TvAnnouncement) {
      const query = id
        ? admin.from("tv_announcements").update(row(a)).eq("id", id).select(columns)
        : admin.from("tv_announcements").insert(row(a)).select(columns);
      const { data, error } = await query;
      if (error) throw error;
      const saved = (data as Row[])[0];
      return saved ? announcementOut(saved) : null;
    },
    async deleteAnnouncement(id: string) {
      const { data, error } = await admin.rpc("tv_announcement_delete", { p_id: id });
      if (error) throw error;
      return data === true;
    },
  };
}
