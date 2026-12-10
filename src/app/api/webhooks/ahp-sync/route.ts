import { pointsForDay, type AttendanceEvent } from "@/lib/domain/attendance";
import { gymMonthTotalSeq, type GymMonthTotalEvent } from "@/lib/domain/gym-month-total";
import { entitlementsFrom, type MembershipChangedEvent } from "@/lib/domain/membership";
import { tvTodaySeq, type TvTodayEvent } from "@/lib/domain/tv-today";
import { ahpSyncWebhookSchema } from "@/lib/domain/webhook";
import { getServerEnv } from "@/lib/env.server";
import { verifyAhpSyncSignature } from "@/lib/security/ahp-sync-signature";
import { recordSecurityEvent } from "@/lib/security/events";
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
// Reply (agreed with ahp-sync): {"accepted": n, "retry": [event_id, …]}.
// "accepted" counts events now settled here: applied, already held, or older
// than what Rewards has. "retry" lists events Rewards did not store (a member
// it doesn't know yet) so ahp-sync keeps and resends them.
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
    recordSecurityEvent(request, "webhook_bad_signature");
    return reply({ error: "bad_signature" }, 401);
  }

  let json: unknown;
  try { json = JSON.parse(body); } catch { return reply({ error: "invalid" }, 400); }
  const parsed = ahpSyncWebhookSchema.safeParse(json);
  if (!parsed.success) return reply({ error: "invalid" }, 400);

  const limit = await takeRateLimit("ahp-sync-webhook", clientAddress(request), 120, 60);
  if (limit === "unavailable") return reply({ error: "unavailable" }, 503);
  if (limit === "limited") {
    recordSecurityEvent(request, "webhook_429");
    return reply({ error: "rate_limited" }, 429);
  }

  const days = parsed.data.events.filter((event): event is AttendanceEvent => event.type === "attendance.day");
  const memberships = parsed.data.events.filter((event): event is MembershipChangedEvent => event.type === "membership.changed");
  const totals = parsed.data.events.filter((event): event is GymMonthTotalEvent => event.type === "gym.month_total");
  const tvDays = parsed.data.events.filter((event): event is TvTodayEvent => event.type === "tv.today");

  try {
    const admin = createAdminClient();
    let accepted = 0;
    const retry: string[] = [];
    // Each apply is one database call; if either fails, the whole batch is
    // retried, and anything the first one stored comes back as a duplicate.
    const settle = (data: unknown) => {
      if (!data || typeof data !== "object") throw new Error("unexpected apply result");
      const result = data as { applied?: number; duplicate?: number; stale?: number; unknown_ids?: unknown };
      accepted += (result.applied ?? 0) + (result.duplicate ?? 0) + (result.stale ?? 0);
      if (Array.isArray(result.unknown_ids)) retry.push(...result.unknown_ids.filter((id): id is string => typeof id === "string"));
    };

    if (days.length > 0) {
      const { data: settings, error: settingsError } = await admin.from("settings")
        .select("points_checkin, points_recovery, points_start_date").single();
      if (settingsError || !settings) return reply({ error: "unavailable" }, 503);
      const rules = { pointsStartDate: settings.points_start_date, checkin: settings.points_checkin, recovery: settings.points_recovery };
      const { data, error } = await admin.rpc("apply_attendance_days", { p_events: days.map((event) => ({
        event_id: event.event_id, member: event.member, date: event.date, kinds: event.kinds, seq: event.seq,
        points: pointsForDay(event.date, event.kinds, rules),
        // The Early bird flag, only when the gym sent it (the database keeps it only on gym or recovery days).
        ...(event.earlyBird === undefined ? {} : { early_bird: event.earlyBird }),
      })) });
      if (error) return reply({ error: "unavailable" }, 503);
      settle(data);
    }

    if (memberships.length > 0) {
      const { data, error } = await admin.rpc("apply_membership_changes", { p_events: memberships.map((event) => ({
        event_id: event.event_id, member: event.member, seq: event.seq,
        membership_type: event.planKind, entitlements: entitlementsFrom(event),
      })) });
      if (error) return reply({ error: "unavailable" }, 503);
      settle(data);
    }

    // The gym's month total (aggregate, no member, so nothing to retry for an unknown member). The database
    // keeps the newest count per month; one it refuses as impossible makes this request a 400.
    if (totals.length > 0) {
      const { data, error } = await admin.rpc("apply_gym_month_totals", { p_events: totals.map((event) => ({
        event_id: event.event_id, month: event.month, as_of: event.asOf, member_days: event.memberDays,
        seq: gymMonthTotalSeq(event.event_id) ?? 1, ...(event.today === undefined ? {} : { today: event.today }),
      })) });
      if (error) return reply({ error: "unavailable" }, 503);
      if (data && typeof data === "object" && Number((data as { rejected?: unknown }).rejected ?? 0) > 0) return reply({ error: "invalid" }, 400);
      settle(data);
    }

    // The wall TV's daily numbers (aggregate and names only, nothing to retry: an unknown member number is ignored).
    if (tvDays.length > 0) {
      const { data, error } = await admin.rpc("apply_tv_today", { p_events: tvDays.map((event) => ({
        event_id: event.event_id, date: event.date, seq: tvTodaySeq(event.event_id) ?? 1,
        birthdays: event.birthdays, all_time: event.allTime,
      })) });
      if (error) return reply({ error: "unavailable" }, 503);
      if (data && typeof data === "object" && Number((data as { rejected?: unknown }).rejected ?? 0) > 0) return reply({ error: "invalid" }, 400);
      settle(data);
    }

    return reply({ accepted, retry }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
