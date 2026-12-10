import { localDate } from "@/lib/domain/attendance";
import { tvKeyOk, tvStore } from "@/lib/tv/server";
import { tvScenes, tvSnapshotSchema } from "@/lib/tv/view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The gym wall TV's data, read by /tv every minute (Nash, 10 Dec). No member login: the TV's key in x-tv-key.
//   GET  ->  200 {v:1, today, scenes:[…]} | 404 {error:"not_available"} (no or wrong key) | 503 {error:"unavailable"}
// Names are opted-in competing members only (the database decides); nothing here logs them.
const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export async function GET(request: Request) {
  if (!tvKeyOk(request)) return reply({ error: "not_available" }, 404);
  try {
    const store = tvStore();
    const now = Date.now();
    const today = localDate(now, await store.timeZone());
    const snapshot = tvSnapshotSchema.parse(await store.snapshot(today, new Date(now).toISOString()));
    return reply({ v: 1, today, scenes: tvScenes(snapshot) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
