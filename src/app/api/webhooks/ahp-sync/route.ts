import { attendanceWebhookSchema, pointsForDay } from "@/lib/domain/attendance";
import { getServerEnv } from "@/lib/env.server";
import { verifyAhpSyncSignature } from "@/lib/security/ahp-sync-signature";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Attended days from ahp-sync (contract: BRIEF-rewards-connect-build-2026-12-03.md).
// Order of checks: configured, small enough, signed, well formed, not flooding.
// The signature comes before the rate limit so unsigned traffic never causes a
// database write. ahp-sync retries anything that isn't a 200, and repeats are
// harmless (event ids are deduplicated).
//
// "accepted" counts the events Rewards now holds: applied, already held, or
// older than what it has. Events for a member Rewards doesn't know yet are
// listed in "not_accepted" and are not recorded, so ahp-sync keeps and resends them.
const MAX_BYTES = 256 * 1024;

const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readLimited(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function POST(request: Request) {
  let secret: string | undefined;
  try { secret = getServerEnv().AHP_SYNC_WEBHOOK_SECRET; } catch { secret = undefined; }
  if (!secret) return reply({ error: "not_configured" }, 503);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return reply({ error: "too_large" }, 413);
  const body = await readLimited(request);
  if (body === null) return reply({ error: "too_large" }, 413);

  if (!verifyAhpSyncSignature({ secret, time: request.headers.get("x-ahp-time"), signature: request.headers.get("x-ahp-signature"), body })) {
    return reply({ error: "bad_signature" }, 401);
  }

  let json: unknown;
  try { json = JSON.parse(body); } catch { return reply({ error: "invalid" }, 400); }
  const parsed = attendanceWebhookSchema.safeParse(json);
  if (!parsed.success) return reply({ error: "invalid" }, 400);

  const limit = await takeRateLimit("ahp-sync-webhook", clientAddress(request), 120, 60);
  if (limit === "unavailable") return reply({ error: "unavailable" }, 503);
  if (limit === "limited") return reply({ error: "rate_limited" }, 429);

  try {
    const admin = createAdminClient();
    const { data: settings, error: settingsError } = await admin.from("settings")
      .select("points_checkin, points_recovery, points_start_date").single();
    if (settingsError || !settings) return reply({ error: "unavailable" }, 503);
    const rules = { pointsStartDate: settings.points_start_date, checkin: settings.points_checkin, recovery: settings.points_recovery };

    const events = parsed.data.events.map((event) => ({
      event_id: event.event_id, member: event.member, date: event.date, kinds: event.kinds, seq: event.seq,
      points: pointsForDay(event.date, event.kinds, rules),
    }));
    const { data, error } = await admin.rpc("apply_attendance_days", { p_events: events });
    if (error || !data || typeof data !== "object") return reply({ error: "unavailable" }, 503);
    const result = data as { applied?: number; duplicate?: number; stale?: number; unknown_ids?: unknown };
    const notAccepted = Array.isArray(result.unknown_ids) ? result.unknown_ids.filter((id): id is string => typeof id === "string") : [];
    const accepted = (result.applied ?? 0) + (result.duplicate ?? 0) + (result.stale ?? 0);
    return reply({ accepted, not_accepted: notAccepted, applied: result.applied ?? 0, duplicate: result.duplicate ?? 0, stale: result.stale ?? 0 }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
